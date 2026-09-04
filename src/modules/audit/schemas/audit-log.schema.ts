import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AuditLogDocument = HydratedDocument<AuditLog>;

@Schema({ collection: 'auditLogs', timestamps: { createdAt: true, updatedAt: false } })
export class AuditLog {
  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  actorId?: Types.ObjectId | null;

  @Prop({ required: true }) actorRole!: string;

  @Prop({ type: Types.ObjectId, ref: 'Organization', index: true })
  organizationId?: Types.ObjectId | null;

  /** Ex: 'auth.register', 'doctor.verify', 'consent.grant'... */
  @Prop({ required: true, index: true }) action!: string;

  @Prop() targetType?: string;
  @Prop({ type: Types.ObjectId }) targetId?: Types.ObjectId;

  /** Avant/après. Les champs sensibles doivent être redactés par le code appelant. */
  @Prop({ type: Object }) payload?: Record<string, unknown>;

  @Prop() ipAddress?: string;
  @Prop() userAgent?: string;
  @Prop() requestId?: string;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);
AuditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });
