import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditService } from '@modules/audit/audit.service';
import { DiseasesService } from '@modules/diseases/diseases.service';
import { getRequestContext } from '@common/context/request-context';
import {
  AddPatientDiseaseDto,
  UpdatePatientDiseaseDto,
} from './dto/patient-disease.dto';
import {
  PatientDisease,
  PatientDiseaseDocument,
} from './schemas/patient-disease.schema';

@Injectable()
export class PatientDiseasesService {
  private readonly logger = new Logger(PatientDiseasesService.name);

  constructor(
    @InjectModel(PatientDisease.name)
    private readonly model: Model<PatientDiseaseDocument>,
    private readonly diseases: DiseasesService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Liste les maladies d'un patient.
   * On bypass le tenant scope ici : `patientId` étant la userId unique
   * globalement, le filtre est déjà strictement scopé à l'utilisateur.
   * Cela évite les incohérences d'orgId si l'organisation de l'utilisateur
   * a été ré-affectée (changement de centre, etc.).
   */
  async listForPatient(patientId: string | Types.ObjectId) {
    return this.model
      .find({ patientId }, null, { bypassTenant: true } as any)
      .populate('diseaseId')
      .sort({ status: 1, startedAt: -1 })
      .exec();
  }

  async add(patientId: string | Types.ObjectId, dto: AddPatientDiseaseDto) {
    const ctx = getRequestContext();

    // Vérifie que la maladie existe et est active
    const disease = await this.diseases.findById(dto.diseaseId);
    if (!disease.isActive) {
      throw new ConflictException({
        code: 'disease_not_active',
        message: 'Cette maladie n’est pas disponible actuellement.',
      });
    }

    // Vérifie unicité avec BYPASS tenant — le doublon est interdit même si
    // un autre tenant détient déjà la combinaison. L'index unique Mongo ne
    // contenant pas organizationId, on doit détecter cross-org pour éviter
    // un E11000 brut renvoyé en 500.
    const exists = await this.model
      .findOne(
        { patientId, diseaseId: dto.diseaseId },
        null,
        { bypassTenant: true } as any,
      )
      .exec();
    if (exists) {
      this.logger.warn(
        `[add] doublon détecté ctx.orgId=${ctx?.organizationId} ` +
          `existing.orgId=${(exists as any).organizationId} ` +
          `patientId=${patientId} diseaseId=${dto.diseaseId}`,
      );
      throw new ConflictException({
        code: 'patient_disease_already_added',
        message: 'Vous suivez déjà cette maladie.',
      });
    }

    try {
      const created = await this.model.create({
        patientId: new Types.ObjectId(String(patientId)),
        diseaseId: new Types.ObjectId(dto.diseaseId),
        severity: dto.severity ?? null,
        diagnosedAt: dto.diagnosedAt ? new Date(dto.diagnosedAt) : null,
        notes: dto.notes ?? null,
      });

      await this.audit.log({
        action: 'patient_disease.add',
        targetType: 'patientDisease',
        targetId: created._id as Types.ObjectId,
        payload: { diseaseId: dto.diseaseId, code: disease.code },
      });

      this.logger.debug(
        `[add] créé orgId=${(created as any).organizationId} id=${created._id}`,
      );
      return created.populate('diseaseId');
    } catch (err: any) {
      // Filet de sécurité : si l'index unique sort un E11000 malgré le check,
      // on renvoie un 409 propre au lieu d'un 500.
      if (err?.code === 11000) {
        throw new ConflictException({
          code: 'patient_disease_already_added',
          message: 'Vous suivez déjà cette maladie.',
        });
      }
      throw err;
    }
  }

  async update(
    patientId: string | Types.ObjectId,
    id: string,
    dto: UpdatePatientDiseaseDto,
  ) {
    const found = await this.model.findOne(
      { _id: id, patientId },
      null,
      { bypassTenant: true } as any,
    );
    if (!found) {
      throw new NotFoundException({
        code: 'patient_disease_not_found',
        message: 'Suivi de maladie introuvable.',
      });
    }

    if (dto.status) {
      found.status = dto.status;
      if (dto.status === 'resolved') {
        found.endedAt = new Date();
      } else if (found.endedAt && dto.status === 'active') {
        found.endedAt = null;
      }
    }
    if (dto.severity !== undefined) found.severity = dto.severity;
    if (dto.notes !== undefined) found.notes = dto.notes;
    await found.save();

    await this.audit.log({
      action: 'patient_disease.update',
      targetType: 'patientDisease',
      targetId: found._id as Types.ObjectId,
      payload: { fields: Object.keys(dto) },
    });

    return found.populate('diseaseId');
  }

  async remove(patientId: string | Types.ObjectId, id: string) {
    const found = await this.model.findOne(
      { _id: id, patientId },
      null,
      { bypassTenant: true } as any,
    );
    if (!found) {
      throw new NotFoundException({
        code: 'patient_disease_not_found',
        message: 'Suivi de maladie introuvable.',
      });
    }
    await found.deleteOne();

    await this.audit.log({
      action: 'patient_disease.delete',
      targetType: 'patientDisease',
      targetId: found._id as Types.ObjectId,
    });
  }
}
