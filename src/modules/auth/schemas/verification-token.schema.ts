import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type VerificationTokenDocument = HydratedDocument<VerificationToken>;

export enum VerificationChannel {
  SMS = 'sms',
  EMAIL = 'email',
}

export enum VerificationPurpose {
  PHONE_VERIFICATION = 'phone_verification',
  EMAIL_VERIFICATION = 'email_verification',
  PASSWORD_RESET = 'password_reset',
  TWO_FACTOR_LOGIN = '2fa_login',
}

@Schema({ collection: 'verificationTokens', timestamps: { createdAt: true, updatedAt: false } })
export class VerificationToken {
  @Prop({ type: Types.ObjectId, ref: 'User' }) userId?: Types.ObjectId | null;

  @Prop({ type: String, enum: VerificationChannel, required: true })
  channel!: VerificationChannel;

  @Prop({ type: String, enum: VerificationPurpose, required: true })
  purpose!: VerificationPurpose;

  /** Phone E164 ou email */
  @Prop({ required: true, index: true }) target!: string;

  /** Bcrypt du code OTP, jamais le code en clair. */
  @Prop({ required: true }) codeHash!: string;

  @Prop({ default: 0 }) attempts!: number;

  @Prop({ required: true }) expiresAt!: Date;

  @Prop({ type: Date, default: null }) consumedAt?: Date | null;
}

export const VerificationTokenSchema = SchemaFactory.createForClass(VerificationToken);
VerificationTokenSchema.index({ target: 1, purpose: 1 });
// TTL : Mongo supprime automatiquement les docs après expiresAt
VerificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
