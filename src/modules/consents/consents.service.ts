import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { getRequestContext } from '@common/context/request-context';
import { AuditService } from '@modules/audit/audit.service';
import { ConsentScopeDto } from './dto/consent.dto';
import {
  ConsentStatus,
  DataSharingConsent,
  DataSharingConsentDocument,
} from './schemas/data-sharing-consent.schema';

export type ConsentScopeKey =
  | 'rehabSessions'
  | 'treatments'
  | 'diseases'
  | 'vrDetails'
  | 'messages';

@Injectable()
export class ConsentsService {
  private readonly logger = new Logger(ConsentsService.name);

  constructor(
    @InjectModel(DataSharingConsent.name)
    private readonly model: Model<DataSharingConsentDocument>,
    private readonly audit: AuditService,
  ) {}

  // ─── Lookup ────────────────────────────────────────────────
  /**
   * Cast explicite en `ObjectId` : `findOne({ patientId: "string" })` peut
   * retourner null sous Mongoose 8 + strictQuery même quand le doc existe,
   * ce qui provoquait des E11000 sur le create de fallback. Voir aussi
   * `doctors.service.ts` et `patient-diseases.service.ts`.
   */
  async findByPair(
    patientId: string | Types.ObjectId,
    doctorId: string | Types.ObjectId,
  ): Promise<DataSharingConsentDocument | null> {
    return this.model
      .findOne({
        patientId: new Types.ObjectId(String(patientId)),
        doctorId: new Types.ObjectId(String(doctorId)),
      })
      .exec();
  }

  async listForPatient(patientId: string | Types.ObjectId) {
    return this.model
      .find({ patientId: new Types.ObjectId(String(patientId)) })
      .populate('doctorId', 'firstName lastName')
      .sort({ updatedAt: -1 })
      .exec();
  }

  async listGrantedForDoctor(doctorId: string | Types.ObjectId) {
    return this.model
      .find({
        doctorId: new Types.ObjectId(String(doctorId)),
        status: ConsentStatus.GRANTED,
      })
      .populate('patientId', 'firstName lastName phoneE164')
      .sort({ grantedAt: -1 })
      .exec();
  }

  // ─── Création/initialisation pending (au moment de la 1ʳᵉ relation) ──
  /**
   * S'assure qu'un consent existe pour ce (patient, doctor).
   * Si absent : crée en `PENDING` avec scope vide → le patient devra ensuite valider.
   * Idempotent : si une race condition produit un E11000 (deux tentatives
   * simultanées), on retombe sur le doc existant.
   */
  async ensurePending(
    patientId: string | Types.ObjectId,
    doctorId: string | Types.ObjectId,
  ): Promise<DataSharingConsentDocument> {
    const existing = await this.findByPair(patientId, doctorId);
    if (existing) return existing;
    try {
      return await this.model.create({
        patientId: new Types.ObjectId(String(patientId)),
        doctorId: new Types.ObjectId(String(doctorId)),
        status: ConsentStatus.PENDING,
        scope: {
          rehabSessions: false,
          treatments: false,
          diseases: false,
          vrDetails: false,
          messages: false,
        },
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        const found = await this.findByPair(patientId, doctorId);
        if (found) return found;
      }
      throw err;
    }
  }

  // ─── Grant / Revoke (par le patient lui-même) ────────────
  async grantOrUpdate(
    patientId: string | Types.ObjectId,
    doctorId: string,
    scope: ConsentScopeDto,
  ): Promise<DataSharingConsentDocument> {
    const ctx = getRequestContext();
    const consent =
      (await this.findByPair(patientId, doctorId)) ??
      (await this.ensurePending(patientId, doctorId));

    // Calcul du nouveau scope (merge avec l'existant pour accepter un partial)
    const newScope = {
      rehabSessions: scope.rehabSessions ?? consent.scope?.rehabSessions ?? false,
      treatments: scope.treatments ?? consent.scope?.treatments ?? false,
      diseases: scope.diseases ?? consent.scope?.diseases ?? false,
      vrDetails: scope.vrDetails ?? consent.scope?.vrDetails ?? false,
      messages: scope.messages ?? consent.scope?.messages ?? false,
    };
    const anyTrue = Object.values(newScope).some((v) => v === true);

    // Mise à jour ATOMIQUE via findOneAndUpdate + $set : on évite les pièges
    // de persistance des subdocuments embedded (assignation `consent.scope = ...`
    // qui pouvait être perdue côté Mongoose 8). Direct DB write.
    const updated = await this.model
      .findOneAndUpdate(
        { _id: consent._id },
        {
          $set: {
            scope: newScope,
            status: anyTrue ? ConsentStatus.GRANTED : ConsentStatus.REVOKED,
            grantedAt: anyTrue ? new Date() : null,
            revokedAt: anyTrue ? null : new Date(),
            ipAddress: ctx?.ipAddress ?? null,
            userAgent: ctx?.userAgent ?? null,
          },
        },
        { new: true },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException({
        code: 'consent_not_found_after_update',
        message: 'Impossible de mettre à jour le consentement.',
      });
    }

    this.logger.debug?.(
      `[grantOrUpdate] saved doctor=${String(doctorId)} patient=${String(
        patientId,
      )} status=${updated.status} scope.messages=${updated.scope?.messages}`,
    );

    await this.audit.log({
      action: anyTrue ? 'consent.grant' : 'consent.revoke_by_unset',
      targetType: 'dataSharingConsent',
      targetId: updated._id as Types.ObjectId,
      payload: { doctorId, scope: newScope },
    });
    return updated;
  }

  async revoke(
    patientId: string | Types.ObjectId,
    doctorId: string,
  ): Promise<DataSharingConsentDocument> {
    const consent = await this.findByPair(patientId, doctorId);
    if (!consent) {
      throw new NotFoundException({
        code: 'consent_not_found',
        message: 'Aucun consentement existant pour ce médecin.',
      });
    }
    consent.status = ConsentStatus.REVOKED;
    consent.revokedAt = new Date();
    consent.scope = {
      rehabSessions: false,
      treatments: false,
      diseases: false,
      vrDetails: false,
      messages: false,
    } as any;
    await consent.save();

    await this.audit.log({
      action: 'consent.revoke',
      targetType: 'dataSharingConsent',
      targetId: consent._id as Types.ObjectId,
      payload: { doctorId },
    });
    return consent;
  }

  // ─── Helper enforcement : un médecin peut-il voir un champ d'un patient ? ──
  /**
   * Retourne `true` si le médecin a un consent GRANTED couvrant ce scope pour ce patient.
   * Si `false`, le code appelant doit MASQUER la donnée (et non lever d'erreur,
   * pour préserver la fluidité UX).
   */
  async canDoctorSee(
    doctorId: string | Types.ObjectId,
    patientId: string | Types.ObjectId,
    scopeKey: ConsentScopeKey,
  ): Promise<boolean> {
    // Lecture lean : plain object, pas de subdoc magic Mongoose qui pourrait
    // masquer le scope. Cast ObjectId explicite obligatoire.
    const consent = await this.model
      .findOne({
        patientId: new Types.ObjectId(String(patientId)),
        doctorId: new Types.ObjectId(String(doctorId)),
      })
      .lean()
      .exec();
    const scopeVal = consent?.scope
      ? (consent.scope as Record<string, unknown>)[scopeKey]
      : undefined;
    const result =
      !!consent &&
      consent.status === ConsentStatus.GRANTED &&
      scopeVal === true;
    this.logger.debug?.(
      `[canDoctorSee] doctor=${String(doctorId)} patient=${String(
        patientId,
      )} key=${scopeKey} found=${!!consent} status=${consent?.status ?? "none"} ` +
        `scopeVal=${String(scopeVal)} result=${result}`,
    );
    return result;
  }

  /**
   * Retourne tous les scopes accordés par ce patient à ce médecin (utile pour le badge UI).
   */
  async getScope(
    doctorId: string | Types.ObjectId,
    patientId: string | Types.ObjectId,
  ): Promise<Record<ConsentScopeKey, boolean>> {
    // Lecture lean comme canDoctorSee, pour cohérence et fiabilité.
    const consent = await this.model
      .findOne({
        patientId: new Types.ObjectId(String(patientId)),
        doctorId: new Types.ObjectId(String(doctorId)),
      })
      .lean()
      .exec();
    const blank: Record<ConsentScopeKey, boolean> = {
      rehabSessions: false,
      treatments: false,
      diseases: false,
      vrDetails: false,
      messages: false,
    };
    if (!consent || consent.status !== ConsentStatus.GRANTED) return blank;
    const s = (consent.scope ?? {}) as Record<string, unknown>;
    return {
      rehabSessions: s.rehabSessions === true,
      treatments: s.treatments === true,
      diseases: s.diseases === true,
      vrDetails: s.vrDetails === true,
      messages: s.messages === true,
    };
  }
}
