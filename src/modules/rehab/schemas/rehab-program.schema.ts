import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RehabProgramDocument = HydratedDocument<RehabProgram>;

export enum RehabProgramType {
  STANDARD = 'standard', // catalogue global, non scopé organisation
  CUSTOM = 'custom',     // créé par un médecin pour un patient
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ _id: true })
class RehabProgramStage {
  _id?: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  order!: number;

  @Prop({ type: LocalizedStringSchema, required: true })
  title!: LocalizedString;

  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  /** Liste ordonnée d'exercices à compléter pour valider cette étape. */
  @Prop({ type: [Types.ObjectId], ref: 'Exercise', required: true, default: [] })
  exerciseIds!: Types.ObjectId[];

  /** Nombre de répétitions par exercice (ex: 3 sessions par exercice avant déblocage). */
  @Prop({ default: 1, min: 1 })
  requiredCompletions!: number;

  /** Critère minimum pour valider l'étape (% d'exercices terminés). */
  @Prop({ default: 80, min: 1, max: 100 })
  completionThreshold!: number;
}
const RehabProgramStageSchema = SchemaFactory.createForClass(RehabProgramStage);

@Schema({ collection: 'rehabPrograms', timestamps: true })
export class RehabProgram {
  @Prop({ type: LocalizedStringSchema, required: true })
  name!: LocalizedString;

  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  @Prop({ type: Types.ObjectId, ref: 'Disease', required: true, index: true })
  diseaseId!: Types.ObjectId;

  @Prop({ default: 'beginner' }) level!: string;

  @Prop({ type: [RehabProgramStageSchema], default: [] })
  stages!: RehabProgramStage[];

  @Prop({
    type: String,
    enum: RehabProgramType,
    default: RehabProgramType.STANDARD,
    index: true,
  })
  type!: RehabProgramType;

  // Pour les programmes custom :
  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdByDoctorId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  assignedToPatientId?: Types.ObjectId | null;

  /**
   * organizationId est requis UNIQUEMENT pour les programmes CUSTOM (tenant-scoped).
   * Les programmes STANDARD sont globaux (organizationId=null, bypass tenant).
   */
  @Prop({ type: Types.ObjectId, ref: 'Organization', default: null, index: true })
  organizationId?: Types.ObjectId | null;

  @Prop({ default: true }) isActive!: boolean;
}

export const RehabProgramSchema = SchemaFactory.createForClass(RehabProgram);
RehabProgramSchema.index({ diseaseId: 1, type: 1, isActive: 1 });
RehabProgramSchema.index({ assignedToPatientId: 1 });

// Tenant-scope géré MANUELLEMENT dans RehabService :
// - les programmes type=STANDARD sont globaux (lecture libre)
// - les programmes type=CUSTOM sont filtrés par organizationId dans les services
