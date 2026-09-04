import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { DoctorStatus } from '@common/enums/role.enum';

export type DoctorProfileDocument = HydratedDocument<DoctorProfile>;

export enum DoctorDocumentType {
  LICENSE = 'license',
  DIPLOMA = 'diploma',
  ID_CARD = 'id_card',
  OTHER = 'other',
}

/**
 * Pour `ID_CARD` : permet de distinguer recto et verso quand le médecin
 * téléverse deux photos. Reste `null` pour un PDF unique ou pour les autres
 * types de documents (license, diploma, other).
 */
export enum DoctorDocumentSide {
  RECTO = 'recto',
  VERSO = 'verso',
}

export enum DoctorStructureType {
  PRIVATE_OFFICE = 'private_office',
  HOSPITAL = 'hospital',
  CLINIC = 'clinic',
  NGO = 'ngo',
  FREELANCE = 'freelance',
}

@Schema({ _id: true, timestamps: { createdAt: 'uploadedAt', updatedAt: false } })
export class DoctorDocument {
  _id?: Types.ObjectId;

  @Prop({ type: String, enum: DoctorDocumentType, required: true })
  type!: DoctorDocumentType;

  /**
   * Côté du document pour les pièces d'identité photographiées.
   * `null` pour un document unique (PDF) ou pour les autres types.
   */
  @Prop({ type: String, enum: DoctorDocumentSide, default: null })
  side?: DoctorDocumentSide | null;

  /** Clé de stockage privée (R2 ou local dev). Jamais exposée directement. */
  @Prop({ required: true }) storageKey!: string;

  @Prop({ required: true }) fileName!: string;
  @Prop({ required: true }) mimeType!: string;
  @Prop({ required: true }) size!: number;

  uploadedAt?: Date;
}
const DoctorDocumentSchema = SchemaFactory.createForClass(DoctorDocument);

@Schema({ _id: false })
export class DoctorBio {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const DoctorBioSchema = SchemaFactory.createForClass(DoctorBio);

@Schema({ collection: 'doctorProfiles', timestamps: true })
export class DoctorProfile {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ default: null }) licenseNumber?: string;

  @Prop({ length: 2, default: null }) licenseCountry?: string;

  @Prop({ default: null }) specialty?: string;

  @Prop({ type: [String], default: [] }) subSpecialties!: string[];

  @Prop({ type: String, enum: DoctorStructureType, default: null })
  structureType?: DoctorStructureType;

  @Prop({ default: null }) structureName?: string;

  @Prop({ type: DoctorBioSchema, default: () => ({}) })
  bio!: DoctorBio;

  @Prop({ type: [String], default: [] }) languagesSpoken!: string[];

  @Prop({ type: [DoctorDocumentSchema], default: [] })
  documents!: DoctorDocument[];

  @Prop({
    type: String,
    enum: DoctorStatus,
    default: DoctorStatus.INCOMPLETE_PROFILE,
    index: true,
  })
  doctorStatus!: DoctorStatus;

  @Prop({ type: Date, default: null }) submittedAt?: Date | null;
  @Prop({ type: Date, default: null }) reviewedAt?: Date | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  reviewedBy?: Types.ObjectId | null;

  @Prop({ type: String, default: null }) rejectionReason?: string | null;

  @Prop({ type: Date, default: null }) verifiedAt?: Date | null;

  @Prop({ default: true }) acceptingNewPatients!: boolean;
}

export const DoctorProfileSchema = SchemaFactory.createForClass(DoctorProfile);
DoctorProfileSchema.index({ doctorStatus: 1, submittedAt: 1 });
DoctorProfileSchema.index({ specialty: 1, organizationId: 1 });
