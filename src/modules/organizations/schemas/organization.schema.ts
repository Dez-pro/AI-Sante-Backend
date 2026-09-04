import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { OrganizationType } from '@common/enums/role.enum';

export type OrganizationDocument = HydratedDocument<Organization>;

@Schema({ _id: false })
export class OrganizationSettings {
  @Prop({ default: 'fr' }) defaultLanguage!: string;
  @Prop({ default: 'UTC' }) timezone!: string;
  @Prop() logoUrl?: string;
  @Prop() primaryColor?: string;
}
const OrganizationSettingsSchema = SchemaFactory.createForClass(OrganizationSettings);

@Schema({ collection: 'organizations', timestamps: true })
export class Organization {
  @Prop({ type: String, enum: OrganizationType, required: true })
  type!: OrganizationType;

  @Prop({ required: true }) name!: string;

  @Prop({ type: String, sparse: true, unique: true }) slug?: string;

  @Prop({ required: true }) country!: string;

  @Prop({ required: true }) city!: string;

  @Prop({ type: Types.ObjectId, ref: 'User' }) ownerId?: Types.ObjectId;

  @Prop({ type: [Types.ObjectId], ref: 'User', default: [] })
  adminIds!: Types.ObjectId[];

  @Prop({ type: String, default: 'free' }) plan!: string;

  @Prop({ type: Date, default: null }) planExpiresAt?: Date | null;

  @Prop({ type: OrganizationSettingsSchema, default: () => ({}) })
  settings!: OrganizationSettings;

  @Prop({ default: true }) isActive!: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User' }) createdByAdminId?: Types.ObjectId;
}

export const OrganizationSchema = SchemaFactory.createForClass(Organization);
OrganizationSchema.index({ ownerId: 1 });
OrganizationSchema.index({ type: 1, country: 1 });
