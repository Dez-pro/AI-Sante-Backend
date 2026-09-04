import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RefreshTokenDocument = HydratedDocument<RefreshToken>;

@Schema({ _id: false })
export class RefreshTokenDevice {
  @Prop() userAgent?: string;
  @Prop() ipAddress?: string;
  @Prop() deviceId?: string;
}
const RefreshTokenDeviceSchema = SchemaFactory.createForClass(RefreshTokenDevice);

@Schema({ collection: 'refreshTokens', timestamps: { createdAt: true, updatedAt: false } })
export class RefreshToken {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  /** SHA-256 du token opaque. Jamais le token en clair. */
  @Prop({ required: true, unique: true, index: true })
  tokenHash!: string;

  @Prop({ type: RefreshTokenDeviceSchema, default: () => ({}) })
  deviceInfo!: RefreshTokenDevice;

  @Prop({ required: true }) expiresAt!: Date;

  @Prop({ type: Date, default: null }) revokedAt?: Date | null;

  /** Pour détecter la réutilisation après rotation : si un token révoqué replacedBy est ré-utilisé, on révoque toute la chaîne. */
  @Prop({ type: Types.ObjectId, ref: 'RefreshToken', default: null })
  replacedBy?: Types.ObjectId | null;
}

export const RefreshTokenSchema = SchemaFactory.createForClass(RefreshToken);
// TTL automatique sur expiresAt
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
