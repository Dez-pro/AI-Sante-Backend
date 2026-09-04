import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { AppointmentMode } from './appointment.schema';

export type DoctorAvailabilityDocument = HydratedDocument<DoctorAvailability>;

@Schema({ collection: 'doctorAvailabilities', timestamps: true })
export class DoctorAvailability {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  doctorId!: Types.ObjectId;

  /** 0 = dimanche, 1 = lundi, ..., 6 = samedi. */
  @Prop({ required: true, min: 0, max: 6 })
  weekday!: number;

  /** Format HH:mm (heure locale du médecin — UTC en V1 simplifiée). */
  @Prop({ required: true })
  startTime!: string;

  @Prop({ required: true })
  endTime!: string;

  @Prop({ default: 30, min: 5, max: 240 })
  slotDurationMinutes!: number;

  @Prop({ type: [String], enum: AppointmentMode, default: [AppointmentMode.IN_PERSON] })
  modes!: AppointmentMode[];

  @Prop({ type: Date, default: () => new Date() })
  validFrom!: Date;

  @Prop({ type: Date, default: null })
  validUntil?: Date | null;

  @Prop({ default: true })
  isActive!: boolean;
}

export const DoctorAvailabilitySchema = SchemaFactory.createForClass(
  DoctorAvailability,
);
DoctorAvailabilitySchema.index({ doctorId: 1, weekday: 1, isActive: 1 });
