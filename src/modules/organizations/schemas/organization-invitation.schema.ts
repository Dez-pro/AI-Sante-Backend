import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type OrganizationInvitationDocument = HydratedDocument<OrganizationInvitation>;

export enum OrganizationInvitationStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  EXPIRED = 'expired',
  CANCELLED = 'cancelled',
}

export enum OrganizationInvitationTargetRole {
  MEDECIN = 'medecin',
  ADMIN = 'admin', // V2 : admins secondaires de centre
}

@Schema({ collection: 'organizationInvitations', timestamps: true })
export class OrganizationInvitation {
  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  invitedBy!: Types.ObjectId;

  @Prop({ type: String, default: null })
  targetEmail?: string | null;

  @Prop({ type: String, default: null })
  targetPhoneE164?: string | null;

  @Prop({
    type: String,
    enum: OrganizationInvitationTargetRole,
    default: OrganizationInvitationTargetRole.MEDECIN,
  })
  targetRole!: OrganizationInvitationTargetRole;

  /** Hash SHA-256 du token. Jamais le token en clair. */
  @Prop({ required: true, unique: true, index: true })
  tokenHash!: string;

  @Prop({
    type: String,
    enum: OrganizationInvitationStatus,
    default: OrganizationInvitationStatus.PENDING,
    index: true,
  })
  status!: OrganizationInvitationStatus;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, default: null })
  acceptedAt?: Date | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  acceptedByUserId?: Types.ObjectId | null;

  /** Note libre pour le destinataire. */
  @Prop({ type: String, default: null })
  message?: string | null;
}

export const OrganizationInvitationSchema = SchemaFactory.createForClass(
  OrganizationInvitation,
);
OrganizationInvitationSchema.index({ organizationId: 1, status: 1 });
// TTL automatique : Mongo supprime les docs après expiresAt (7 jours typiquement)
OrganizationInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
