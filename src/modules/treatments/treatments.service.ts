import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditService } from '@modules/audit/audit.service';
import { MedicationsService } from '@modules/medications/medications.service';
import {
  CreateTreatmentDto,
  LogMedicationDto,
  UpdateTreatmentDto,
} from './dto/treatment.dto';
import {
  MedicationLog,
  MedicationLogDocument,
} from './schemas/medication-log.schema';
import { Treatment, TreatmentDocument } from './schemas/treatment.schema';

@Injectable()
export class TreatmentsService {
  constructor(
    @InjectModel(Treatment.name)
    private readonly treatmentModel: Model<TreatmentDocument>,
    @InjectModel(MedicationLog.name)
    private readonly logModel: Model<MedicationLogDocument>,
    private readonly meds: MedicationsService,
    private readonly audit: AuditService,
  ) {}

  // ─── Treatments ────────────────────────────────────────────
  // Cf. patient-diseases.service.ts pour la justification du bypassTenant :
  // patientId est déjà la userId unique globalement, le filtre tenant
  // par-dessus expose à des incohérences si l'organizationId a évolué.
  async listForPatient(patientId: string | Types.ObjectId) {
    return this.treatmentModel
      .find({ patientId, isActive: true }, null, { bypassTenant: true } as any)
      .populate('medicationId')
      .populate('relatedDiseaseId')
      .sort({ startDate: -1 })
      .exec();
  }

  async findOne(patientId: string | Types.ObjectId, id: string) {
    const t = await this.treatmentModel
      .findOne({ _id: id, patientId }, null, { bypassTenant: true } as any)
      .populate('medicationId')
      .populate('relatedDiseaseId');
    if (!t) {
      throw new NotFoundException({
        code: 'treatment_not_found',
        message: 'Traitement introuvable.',
      });
    }
    return t;
  }

  async create(patientId: string | Types.ObjectId, dto: CreateTreatmentDto) {
    // Vérifie que le médicament existe et est actif
    const med = await this.meds.findById(dto.medicationId);
    if (!med.isActive) {
      throw new NotFoundException({
        code: 'medication_not_active',
        message: 'Ce médicament n’est pas disponible.',
      });
    }

    const created = await this.treatmentModel.create({
      patientId: new Types.ObjectId(String(patientId)),
      medicationId: new Types.ObjectId(dto.medicationId),
      relatedDiseaseId: dto.relatedDiseaseId
        ? new Types.ObjectId(dto.relatedDiseaseId)
        : null,
      dosage: dto.dosage,
      frequency: dto.frequency,
      intakeTimes: dto.intakeTimes ?? [],
      startDate: new Date(dto.startDate),
      endDate: dto.endDate ? new Date(dto.endDate) : null,
      prescribedBy: dto.prescribedBy ?? null,
      notes: dto.notes ?? null,
      isActive: true,
    });

    await this.audit.log({
      action: 'treatment.create',
      targetType: 'treatment',
      targetId: created._id as Types.ObjectId,
      payload: { medicationId: dto.medicationId, dosage: dto.dosage },
    });

    return created.populate(['medicationId', 'relatedDiseaseId']);
  }

  async update(
    patientId: string | Types.ObjectId,
    id: string,
    dto: UpdateTreatmentDto,
  ) {
    const t = await this.treatmentModel.findOne(
      { _id: id, patientId },
      null,
      { bypassTenant: true } as any,
    );
    if (!t) {
      throw new NotFoundException({
        code: 'treatment_not_found',
        message: 'Traitement introuvable.',
      });
    }
    if (dto.dosage !== undefined) t.dosage = dto.dosage;
    if (dto.frequency !== undefined) t.frequency = dto.frequency as any;
    if (dto.intakeTimes !== undefined) t.intakeTimes = dto.intakeTimes;
    if (dto.endDate !== undefined) {
      t.endDate = dto.endDate ? new Date(dto.endDate) : null;
      // Si endDate est dans le passé, désactive le traitement
      if (t.endDate && t.endDate < new Date()) t.isActive = false;
    }
    if (dto.notes !== undefined) t.notes = dto.notes;
    await t.save();

    await this.audit.log({
      action: 'treatment.update',
      targetType: 'treatment',
      targetId: t._id as Types.ObjectId,
      payload: { fields: Object.keys(dto) },
    });

    return t.populate(['medicationId', 'relatedDiseaseId']);
  }

  async softDelete(patientId: string | Types.ObjectId, id: string) {
    const t = await this.treatmentModel.findOne(
      { _id: id, patientId },
      null,
      { bypassTenant: true } as any,
    );
    if (!t) {
      throw new NotFoundException({
        code: 'treatment_not_found',
        message: 'Traitement introuvable.',
      });
    }
    t.deletedAt = new Date();
    t.isActive = false;
    await t.save();

    await this.audit.log({
      action: 'treatment.delete',
      targetType: 'treatment',
      targetId: t._id as Types.ObjectId,
    });
  }

  // ─── Medication logs ───────────────────────────────────────
  async logTake(
    patientId: string | Types.ObjectId,
    treatmentId: string,
    dto: LogMedicationDto,
  ) {
    // Vérifie que le treatment appartient bien au patient
    const t = await this.treatmentModel.findOne({ _id: treatmentId, patientId });
    if (!t) {
      throw new NotFoundException({
        code: 'treatment_not_found',
        message: 'Traitement introuvable.',
      });
    }

    const created = await this.logModel.create({
      patientId: new Types.ObjectId(String(patientId)),
      treatmentId: t._id,
      takenAt: dto.takenAt ? new Date(dto.takenAt) : new Date(),
      status: dto.status,
      notes: dto.notes ?? null,
    });

    await this.audit.log({
      action: 'medication.log',
      targetType: 'treatment',
      targetId: t._id as Types.ObjectId,
      payload: { status: dto.status, takenAt: created.takenAt },
    });

    return created;
  }

  async listLogs(
    patientId: string | Types.ObjectId,
    treatmentId?: string,
    fromDate?: string,
    toDate?: string,
    limit = 100,
  ) {
    const filter: any = { patientId };
    if (treatmentId) filter.treatmentId = treatmentId;
    if (fromDate || toDate) {
      filter.takenAt = {};
      if (fromDate) filter.takenAt.$gte = new Date(fromDate);
      if (toDate) filter.takenAt.$lte = new Date(toDate);
    }
    return this.logModel
      .find(filter)
      .sort({ takenAt: -1 })
      .limit(Math.min(limit, 500))
      .exec();
  }
}
