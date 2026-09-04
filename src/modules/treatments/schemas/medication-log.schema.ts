import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type MedicationLogDocument = HydratedDocument<MedicationLog>;

export enum MedicationLogStatus {
  TAKEN = 'taken',
  MISSED = 'missed',
  SKIPPED = 'skipped',
}

@Schema({
  collection: 'medicationLogs',
  timestamps: { createdAt: true, updatedAt: false },
})
export class MedicationLog {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Treatment', required: true, index: true })
  treatmentId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Date, required: true })
  takenAt!: Date;

  @Prop({ type: String, enum: MedicationLogStatus, required: true })
  status!: MedicationLogStatus;

  @Prop({ type: String, default: null }) notes?: string | null;
}

export const MedicationLogSchema = SchemaFactory.createForClass(MedicationLog);
MedicationLogSchema.index({ patientId: 1, takenAt: -1 });
MedicationLogSchema.index({ treatmentId: 1, takenAt: -1 });
MedicationLogSchema.plugin(tenantScopePlugin);
