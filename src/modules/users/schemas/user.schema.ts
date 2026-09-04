import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { UserRole, UserStatus } from '@common/enums/role.enum';

export type UserDocument = HydratedDocument<User>;

@Schema({ collection: 'users', timestamps: true })
export class User {
  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ required: true }) firstName!: string;
  @Prop({ required: true }) lastName!: string;

  @Prop({ required: true, length: 2 }) country!: string;
  @Prop({ required: true }) city!: string;

  @Prop({ required: true }) phoneCountryCode!: string;
  @Prop({ required: true }) phone!: string;

  /** Format E.164 normalisé, ex: +22912345678 — UNIQUE. */
  @Prop({ required: true, unique: true, index: true })
  phoneE164!: string;

  /** Optionnel, unique sparse. */
  @Prop({ type: String, default: null, sparse: true, unique: true })
  email?: string | null;

  @Prop({ required: true, select: false }) passwordHash!: string;

  @Prop({ type: String, enum: UserRole, required: true, index: true })
  role!: UserRole;

  @Prop({ type: String, enum: UserStatus, default: UserStatus.ACTIVE })
  status!: UserStatus;

  @Prop({ default: 'fr' }) preferredLanguage!: string;

  @Prop({ type: Date, default: null }) phoneVerifiedAt?: Date | null;
  @Prop({ type: Date, default: null }) emailVerifiedAt?: Date | null;

  @Prop({ default: false }) twoFactorEnabled!: boolean;
  @Prop({ select: false }) twoFactorSecret?: string;

  @Prop({ default: false }) mustChangePassword!: boolean;

  @Prop({ type: Date, default: null }) lastLoginAt?: Date | null;

  @Prop() avatarUrl?: string;

  /**
   * Médecin référent assigné par le patient (V1).
   * Sert pour la routage des notifications urgentes et la soumission de sessions.
   * En V2 cette assignation passera par un consentement RGPD explicite (DataSharingConsent).
   */
  @Prop({ type: Types.ObjectId, ref: 'User', default: null, index: true })
  referringDoctorId?: Types.ObjectId | null;

  @Prop({ type: Date, default: null }) deletedAt?: Date | null;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ organizationId: 1, role: 1 });
UserSchema.index({ deletedAt: 1 });

// Filtre les utilisateurs soft-deleted par défaut
UserSchema.pre(/^find/, function (this: any, next) {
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
