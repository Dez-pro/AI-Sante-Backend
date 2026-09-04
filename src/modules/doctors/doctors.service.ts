import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DoctorStatus } from '@common/enums/role.enum';
import { AuditService } from '@modules/audit/audit.service';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '@modules/storage/storage.interface';
import { DoctorProfileDto } from './dto/doctor-profile.dto';
import {
  DoctorDocumentSide,
  DoctorDocumentType,
  DoctorProfile,
  DoctorProfileDocument,
} from './schemas/doctor-profile.schema';

const ALLOWED_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/webp',
]);
const MAX_DOC_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class DoctorsService {
  constructor(
    @InjectModel(DoctorProfile.name)
    private readonly profileModel: Model<DoctorProfileDocument>,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly audit: AuditService,
  ) {}

  // ─── Initialisation (utilisé par AuthService.register pour MEDECIN) ─
  async ensureProfile(
    userId: Types.ObjectId | string,
    organizationId: Types.ObjectId | string,
  ): Promise<DoctorProfileDocument> {
    // On force le cast en ObjectId pour éviter les mismatches string/ObjectId
    // qui faisaient retourner null à `findOne` même si le doc existait.
    const userIdObj = new Types.ObjectId(String(userId));
    const existing = await this.profileModel
      .findOne({ userId: userIdObj })
      .exec();
    if (existing) return existing;

    try {
      return await this.profileModel.create({
        userId: userIdObj,
        organizationId: new Types.ObjectId(String(organizationId)),
        doctorStatus: DoctorStatus.INCOMPLETE_PROFILE,
      });
    } catch (err: any) {
      // Race condition : si entre le findOne et le create un autre process
      // (ou un index resté actif après une création antérieure perdue) a
      // créé le profil, on retombe sur le doc existant au lieu de 500.
      if (err?.code === 11000) {
        const found = await this.profileModel
          .findOne({ userId: userIdObj })
          .exec();
        if (found) return found;
      }
      throw err;
    }
  }

  // ─── Lookups ───────────────────────────────────────────────
  async getByUserId(userId: Types.ObjectId | string) {
    return this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .exec();
  }

  async getStatus(userId: Types.ObjectId | string): Promise<DoctorStatus | null> {
    const p = await this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .select('doctorStatus')
      .lean()
      .exec();
    return p?.doctorStatus ?? null;
  }

  // ─── Mise à jour profil (par le médecin lui-même) ──────────
  async updateProfile(userId: Types.ObjectId | string, dto: DoctorProfileDto) {
    const profile = await this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_profile_not_found',
        message: 'Profil médecin introuvable.',
      });
    }

    // Lock pendant l'examen administratif : tant que le dossier est en
    // PENDING, le médecin ne peut plus rien changer (sinon il pourrait
    // modifier ses infos pendant que l'admin les valide).
    if (profile.doctorStatus === DoctorStatus.PENDING) {
      throw new ConflictException({
        code: 'doctor_profile_in_review',
        message:
          "Votre dossier est en cours d'examen. Vous pourrez modifier vos informations après la décision.",
      });
    }

    // Une fois VERIFIED, on bloque les modifs structurantes (license, specialty, structureType)
    // sans repasser par une re-validation admin (à affiner plus tard).
    if (
      profile.doctorStatus === DoctorStatus.VERIFIED &&
      (dto.licenseNumber || dto.licenseCountry || dto.specialty || dto.structureType)
    ) {
      throw new ConflictException({
        code: 'doctor_profile_locked',
        message:
          "Certains champs ne peuvent pas être modifiés après validation. Contactez l'administrateur.",
        details: [
          { code: 'doctor_profile_locked', field: 'licenseNumber/licenseCountry/specialty/structureType' },
        ],
      });
    }

    Object.assign(profile, dto);
    // Si le profil avait été REJECTED, l'édition le ramène à INCOMPLETE
    // (le médecin doit re-soumettre via /submit)
    if (profile.doctorStatus === DoctorStatus.REJECTED) {
      profile.doctorStatus = DoctorStatus.INCOMPLETE_PROFILE;
      profile.rejectionReason = null;
    }
    await profile.save();

    await this.audit.log({
      action: 'doctor.profile.update',
      targetType: 'doctorProfile',
      targetId: profile._id as Types.ObjectId,
      payload: { fields: Object.keys(dto) },
    });
    return profile;
  }

  // ─── Submit pour validation ────────────────────────────────
  async submitForReview(userId: Types.ObjectId | string) {
    const profile = await this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_profile_not_found',
        message: 'Profil médecin introuvable.',
      });
    }

    if (
      profile.doctorStatus !== DoctorStatus.INCOMPLETE_PROFILE &&
      profile.doctorStatus !== DoctorStatus.REJECTED
    ) {
      throw new ConflictException({
        code: 'doctor_status_invalid_for_submit',
        message:
          'Votre profil n’est pas dans un état permettant la soumission.',
      });
    }

    // Vérification complétude
    const missingFields: string[] = [];
    if (!profile.licenseNumber) missingFields.push('licenseNumber');
    if (!profile.licenseCountry) missingFields.push('licenseCountry');
    if (!profile.specialty) missingFields.push('specialty');
    if (!profile.structureType) missingFields.push('structureType');

    const hasLicense = profile.documents.some(
      (d) => d.type === DoctorDocumentType.LICENSE,
    );
    const hasIdCard = profile.documents.some(
      (d) => d.type === DoctorDocumentType.ID_CARD,
    );
    if (!hasLicense) missingFields.push('document:license');
    if (!hasIdCard) missingFields.push('document:id_card');

    if (missingFields.length > 0) {
      throw new BadRequestException({
        code: 'doctor_profile_incomplete',
        message:
          'Veuillez compléter tous les champs et documents requis avant de soumettre.',
        details: missingFields.map((f) => ({ code: 'required', field: f })),
      });
    }

    profile.doctorStatus = DoctorStatus.PENDING;
    profile.submittedAt = new Date();
    profile.reviewedAt = null;
    profile.reviewedBy = null;
    profile.rejectionReason = null;
    await profile.save();

    await this.audit.log({
      action: 'doctor.submit',
      targetType: 'doctorProfile',
      targetId: profile._id as Types.ObjectId,
    });

    return profile;
  }

  // ─── Documents ─────────────────────────────────────────────
  /**
   * Téléverse un document justificatif et gère la déduplication intelligente :
   *
   * - Pour les types `license`, `diploma`, `other` : un seul document par
   *   type. Tout nouvel upload écrase le précédent.
   * - Pour `id_card` :
   *   - Si `side` est fourni (recto/verso) → image, indexée par (type, side).
   *     Recto et verso coexistent.
   *   - Si `side` est absent → traité comme un PDF unique. Sa présence
   *     supprime les éventuelles photos recto/verso (et inversement) car
   *     les deux modes sont exclusifs : on ne mélange jamais PDF et photos.
   */
  async addDocument(
    userId: Types.ObjectId | string,
    type: DoctorDocumentType,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    side: DoctorDocumentSide | null = null,
  ) {
    if (!ALLOWED_DOC_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException({
        code: 'invalid_file_type',
        message: 'Type de fichier non autorisé. Acceptés : PDF, JPEG, PNG, HEIC, WEBP.',
      });
    }
    if (file.size > MAX_DOC_SIZE_BYTES) {
      throw new BadRequestException({
        code: 'file_too_large',
        message: 'Fichier trop volumineux (max 10 Mo).',
      });
    }

    const isPdf = file.mimetype === 'application/pdf';

    // Cohérence : `side` ne s'applique qu'à id_card et seulement aux images.
    if (side && type !== DoctorDocumentType.ID_CARD) {
      throw new BadRequestException({
        code: 'side_not_supported',
        message: 'Le côté (recto/verso) ne s\'applique qu\'à la pièce d\'identité.',
      });
    }
    if (side && isPdf) {
      throw new BadRequestException({
        code: 'side_pdf_conflict',
        message: 'Pour un PDF, ne pas préciser de côté (un seul document suffit).',
      });
    }

    const profile = await this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_profile_not_found',
        message: 'Profil médecin introuvable.',
      });
    }

    // Lock pendant l'examen administratif : pas de changement de documents
    // tant que le dossier est en cours de revue.
    if (profile.doctorStatus === DoctorStatus.PENDING) {
      throw new ConflictException({
        code: 'doctor_profile_in_review',
        message:
          "Votre dossier est en cours d'examen. Les documents ne peuvent plus être modifiés pour le moment.",
      });
    }

    const uploaded = await this.storage.upload({
      buffer: file.buffer,
      fileName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      bucket: 'private',
      pathPrefix: `doctor-documents/${userId}`,
    });

    // Sélectionne les anciens documents à remplacer.
    // - Pour id_card en PDF (side=null) : on remplace tous les documents id_card
    //   existants (recto + verso photos OU ancien PDF).
    // - Pour id_card en image (side=recto|verso) : on remplace UNIQUEMENT le
    //   doc du même côté, OU l'ancien PDF id_card s'il existe (mode exclusif).
    // - Pour les autres types : on remplace tout doc de ce type.
    let toRemove: typeof profile.documents = [] as any;
    if (type === DoctorDocumentType.ID_CARD) {
      if (!side) {
        // PDF unique → on supprime tout ce qui concerne id_card
        toRemove = profile.documents.filter(
          (d) => d.type === DoctorDocumentType.ID_CARD,
        ) as any;
      } else {
        // Photo recto ou verso → supprime ancien doc du même côté
        // + supprime l'éventuel ancien PDF (mode exclusif)
        toRemove = profile.documents.filter(
          (d) =>
            d.type === DoctorDocumentType.ID_CARD &&
            (d.side === side || (d.side ?? null) === null),
        ) as any;
      }
    } else {
      toRemove = profile.documents.filter((d) => d.type === type) as any;
    }

    for (const prev of toRemove) {
      try {
        await this.storage.delete(prev.storageKey);
      } catch {
        // Storage indisponible : on poursuit, l'entrée DB sera supprimée.
      }
    }
    if (toRemove.length > 0) {
      const removedIds = new Set(toRemove.map((d) => String(d._id)));
      profile.documents = profile.documents.filter(
        (d) => !removedIds.has(String(d._id)),
      ) as any;
    }

    profile.documents.push({
      type,
      side: side ?? null,
      storageKey: uploaded.storageKey,
      fileName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    } as any);
    await profile.save();

    const added = profile.documents[profile.documents.length - 1];

    await this.audit.log({
      action: 'doctor.document.upload',
      targetType: 'doctorProfile',
      targetId: profile._id as Types.ObjectId,
      payload: {
        type,
        side: side ?? null,
        fileName: file.originalname,
        mimeType: file.mimetype,
      },
    });

    return added;
  }

  async listDocuments(userId: Types.ObjectId | string) {
    const profile = await this.profileModel
      .findOne({ userId: new Types.ObjectId(String(userId)) })
      .select('documents')
      .lean()
      .exec();
    return profile?.documents ?? [];
  }

  // ─── Admin : validation / rejet ────────────────────────────
  async adminVerify(
    profileUserId: Types.ObjectId | string,
    decision: DoctorStatus.VERIFIED | DoctorStatus.REJECTED | DoctorStatus.SUSPENDED,
    reviewerId: Types.ObjectId | string,
    rejectionReason?: string,
    organizationScope?: Types.ObjectId | string,
  ) {
    const profile = await this.profileModel
      .findOne({
        userId: new Types.ObjectId(String(profileUserId)),
        ...this.organizationFilter(organizationScope),
      })
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_profile_not_found',
        message: 'Profil médecin introuvable.',
      });
    }
    if (
      decision === DoctorStatus.VERIFIED &&
      profile.doctorStatus !== DoctorStatus.PENDING
    ) {
      throw new ConflictException({
        code: 'doctor_status_invalid_for_verify',
        message: 'Seuls les profils en statut pending peuvent être validés.',
      });
    }

    profile.doctorStatus = decision;
    profile.reviewedAt = new Date();
    profile.reviewedBy = new Types.ObjectId(String(reviewerId));
    if (decision === DoctorStatus.VERIFIED) {
      profile.verifiedAt = new Date();
      profile.rejectionReason = null;
    } else if (decision === DoctorStatus.REJECTED) {
      profile.rejectionReason = rejectionReason ?? null;
    }
    await profile.save();

    await this.audit.log({
      action: 'doctor.verify',
      actorId: reviewerId,
      targetType: 'doctorProfile',
      targetId: profile._id as Types.ObjectId,
      payload: { decision, rejectionReason },
    });

    return profile;
  }

  async listPending(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.profileModel
        .find({ doctorStatus: DoctorStatus.PENDING })
        .sort({ submittedAt: 1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'firstName lastName phoneE164 email country city role')
        .exec(),
      this.profileModel.countDocuments({ doctorStatus: DoctorStatus.PENDING }),
    ]);
    return { items, total, page, limit };
  }

  async listByStatus(
    status: DoctorStatus,
    page = 1,
    limit = 20,
    organizationScope?: Types.ObjectId | string,
  ) {
    const skip = (page - 1) * limit;
    const filter = {
      doctorStatus: status,
      ...this.organizationFilter(organizationScope),
    };
    const [items, total] = await Promise.all([
      this.profileModel
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'firstName lastName phoneE164 email country city role')
        .exec(),
      this.profileModel.countDocuments(filter),
    ]);
    return { items, total, page, limit };
  }

  async getByUserIdPopulated(
    userId: Types.ObjectId | string,
    organizationScope?: Types.ObjectId | string,
  ) {
    return this.profileModel
      .findOne({
        userId: new Types.ObjectId(String(userId)),
        ...this.organizationFilter(organizationScope),
      })
      .populate('userId', 'firstName lastName phoneE164 email country city role')
      .exec();
  }

  async getDocumentSignedUrl(
    profileUserId: Types.ObjectId | string,
    docId: string,
    organizationScope?: Types.ObjectId | string,
  ) {
    const profile = await this.profileModel
      .findOne({
        userId: new Types.ObjectId(String(profileUserId)),
        ...this.organizationFilter(organizationScope),
      })
      .exec();
    if (!profile) {
      throw new NotFoundException({
        code: 'doctor_profile_not_found',
        message: 'Profil médecin introuvable.',
      });
    }
    const doc = profile.documents.find((d) => String(d._id) === String(docId));
    if (!doc) {
      throw new NotFoundException({
        code: 'document_not_found',
        message: 'Document introuvable.',
      });
    }
    return this.storage.getSignedUrl({
      storageKey: doc.storageKey,
      expiresInSeconds: 5 * 60,
    });
  }

  private organizationFilter(organizationScope?: Types.ObjectId | string) {
    return organizationScope
      ? { organizationId: new Types.ObjectId(String(organizationScope)) }
      : {};
  }
}
