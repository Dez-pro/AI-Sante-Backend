import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DataSharingConsentDocument = HydratedDocument<DataSharingConsent>;

export enum ConsentStatus {
  PENDING = 'pending',
  GRANTED = 'granted',
  REVOKED = 'revoked',
}

@Schema({ _id: false })
class ConsentScope {
  @Prop({ default: false }) rehabSessions!: boolean;
  @Prop({ default: false }) treatments!: boolean;
  @Prop({ default: false }) diseases!: boolean;
  @Prop({ default: false }) vrDetails!: boolean;
  @Prop({ default: false }) messages!: boolean;
}
const ConsentScopeSchema = SchemaFactory.createForClass(ConsentScope);

@Schema({ collection: 'dataSharingConsents', timestamps: true })
export class DataSharingConsent {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  doctorId!: Types.ObjectId;

  @Prop({ type: ConsentScopeSchema, default: () => ({}) })
  scope!: ConsentScope;

  @Prop({
    type: String,
    enum: ConsentStatus,
    default: ConsentStatus.PENDING,
    index: true,
  })
  status!: ConsentStatus;

  @Prop({ type: Date, default: null }) grantedAt?: Date | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;

  /** Preuves RGPD : IP + UA au moment du consentement. */
  @Prop() ipAddress?: string;
  @Prop() userAgent?: string;

  /** Pour relance non-bloquante (cf. workflow 3 du design). */
  @Prop({ type: Date, default: null })
  lastReminderAt?: Date | null;
}

export const DataSharingConsentSchema = SchemaFactory.createForClass(
  DataSharingConsent,
);
// Un seul consent par (patient, doctor) — facilite update + révocation
DataSharingConsentSchema.index(
  { patientId: 1, doctorId: 1 },
  { unique: true },
);
DataSharingConsentSchema.index({ doctorId: 1, status: 1 });
