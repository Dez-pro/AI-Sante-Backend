import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type AppointmentDocument = HydratedDocument<Appointment>;

export enum AppointmentMode {
  IN_PERSON = 'in_person',
  VIDEO = 'video',
  PHONE = 'phone',
}

export enum AppointmentStatus {
  REQUESTED = 'requested',     // Demande patient en attente de confirmation médecin
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
  NO_SHOW = 'no_show',
}

@Schema({ collection: 'appointments', timestamps: true })
export class Appointment {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  doctorId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Date, required: true, index: true })
  scheduledAt!: Date;

  @Prop({ default: 30, min: 5, max: 240 })
  durationMinutes!: number;

  @Prop({ type: String, enum: AppointmentMode, required: true })
  mode!: AppointmentMode;

  @Prop({
    type: String,
    enum: AppointmentStatus,
    default: AppointmentStatus.REQUESTED,
    index: true,
  })
  status!: AppointmentStatus;

  @Prop({ type: String, default: null }) reason?: string | null;

  /** Notes médecin (privées, jamais exposées au patient). */
  @Prop({ type: String, default: null }) doctorNotes?: string | null;

  @Prop({ type: String, enum: ['patient', 'doctor', 'admin'], default: null })
  cancelledBy?: 'patient' | 'doctor' | 'admin' | null;

  @Prop({ type: String, default: null }) cancellationReason?: string | null;

  @Prop({ type: Date, default: null }) cancelledAt?: Date | null;
  @Prop({ type: Date, default: null }) confirmedAt?: Date | null;
  @Prop({ type: Date, default: null }) completedAt?: Date | null;

  /** Anti-doublon pour les rappels automatiques (cron). */
  @Prop({ type: Object, default: {} })
  remindersSent!: { '24h'?: Date; '1h'?: Date };
}

export const AppointmentSchema = SchemaFactory.createForClass(Appointment);
AppointmentSchema.index({ doctorId: 1, scheduledAt: 1, status: 1 });
AppointmentSchema.index({ patientId: 1, scheduledAt: -1 });

AppointmentSchema.plugin(tenantScopePlugin);
