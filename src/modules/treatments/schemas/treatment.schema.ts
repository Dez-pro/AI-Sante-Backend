import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type TreatmentDocument = HydratedDocument<Treatment>;

@Schema({ _id: false })
class TreatmentFrequency {
  @Prop({ required: true }) timesPerDay!: number;
  @Prop() intervalHours?: number;
}
const TreatmentFrequencySchema = SchemaFactory.createForClass(TreatmentFrequency);

@Schema({ collection: 'treatments', timestamps: true })
export class Treatment {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Medication', required: true, index: true })
  medicationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'PatientDisease', default: null })
  relatedDiseaseId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ required: true }) dosage!: string;

  @Prop({ type: TreatmentFrequencySchema, required: true })
  frequency!: TreatmentFrequency;

  /** Horaires de prise au format HH:mm, ex: ["08:00", "20:00"] */
  @Prop({ type: [String], default: [] })
  intakeTimes!: string[];

  @Prop({ type: Date, required: true }) startDate!: Date;
  @Prop({ type: Date, default: null }) endDate?: Date | null;

  @Prop({ type: String, default: null }) prescribedBy?: string | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  prescribedByDoctorId?: Types.ObjectId | null;

  @Prop({ type: String, default: null }) notes?: string | null;

  @Prop({ default: true, index: true }) isActive!: boolean;

  @Prop({ type: Date, default: null }) deletedAt?: Date | null;
}

export const TreatmentSchema = SchemaFactory.createForClass(Treatment);
TreatmentSchema.index({ patientId: 1, isActive: 1 });
TreatmentSchema.index({ patientId: 1, startDate: -1 });
TreatmentSchema.plugin(tenantScopePlugin);

// Soft delete par défaut
TreatmentSchema.pre(/^find/, function (this: any, next) {
  const filter = this.getFilter();
  if (filter.includeDeleted) {
    delete filter.includeDeleted;
    this.setQuery(filter);
    return next();
  }
  if (!('deletedAt' in filter)) {
    this.setQuery({ ...filter, deletedAt: null });
  }
  next();
});
