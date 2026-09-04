import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

export enum NotificationSeverity {
  INFO = 'info',
  WARNING = 'warning',
  URGENT = 'urgent',
}

export enum NotificationChannel {
  IN_APP = 'in_app',
  EMAIL = 'email',
  SMS = 'sms',
  PUSH = 'push',
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ collection: 'notifications', timestamps: { createdAt: 'sentAt', updatedAt: false } })
export class Notification {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  /** Type métier : 'doctor.session.review_requested', 'patient.session.verdict_ready'... */
  @Prop({ required: true, index: true })
  type!: string;

  @Prop({ type: String, enum: NotificationSeverity, default: NotificationSeverity.INFO, index: true })
  severity!: NotificationSeverity;

  @Prop({ type: [String], enum: NotificationChannel, default: [NotificationChannel.IN_APP] })
  channels!: NotificationChannel[];

  @Prop({ type: LocalizedStringSchema, required: true })
  title!: LocalizedString;

  @Prop({ type: LocalizedStringSchema, required: true })
  body!: LocalizedString;

  /** Données structurées pour deep-linking côté front. */
  @Prop({ type: Object, default: {} })
  data!: Record<string, unknown>;

  @Prop({ type: Date, default: null, index: true })
  readAt?: Date | null;

  /** Channels effectivement utilisés (SMS envoyé, email envoyé, etc.). */
  @Prop({ type: [String], default: [] })
  deliveredVia!: string[];
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ userId: 1, readAt: 1, sentAt: -1 });
NotificationSchema.index({ userId: 1, severity: 1, sentAt: -1 });
