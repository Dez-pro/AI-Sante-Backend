import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type PatientDiseaseDocument = HydratedDocument<PatientDisease>;

export enum PatientDiseaseStatus {
  ACTIVE = 'active',
  PAUSED = 'paused',
  RESOLVED = 'resolved',
}

@Schema({ collection: 'patientDiseases', timestamps: true })
export class PatientDisease {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Disease', required: true, index: true })
  diseaseId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({
    type: String,
    enum: PatientDiseaseStatus,
    default: PatientDiseaseStatus.ACTIVE,
    index: true,
  })
  status!: PatientDiseaseStatus;

  @Prop({ type: String, default: null }) severity?: string | null;

  @Prop({ type: Date, default: null }) diagnosedAt?: Date | null;

  @Prop({ type: Date, default: () => new Date() }) startedAt!: Date;

  @Prop({ type: Date, default: null }) endedAt?: Date | null;

  @Prop({ type: String, default: null }) notes?: string | null;
}

export const PatientDiseaseSchema = SchemaFactory.createForClass(PatientDisease);
// Une maladie ne peut être ajoutée qu'une fois par patient
PatientDiseaseSchema.index({ patientId: 1, diseaseId: 1 }, { unique: true });
PatientDiseaseSchema.index({ patientId: 1, status: 1 });

// Multi-tenant auto via le RequestContext
PatientDiseaseSchema.plugin(tenantScopePlugin);
