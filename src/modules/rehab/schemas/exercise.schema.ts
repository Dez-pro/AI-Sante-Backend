import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ExerciseDocument = HydratedDocument<Exercise>;

export enum ExerciseCategory {
  MOTOR = 'motor',
  COGNITIVE = 'cognitive',
  RESPIRATORY = 'respiratory',
  BALANCE = 'balance',
  FLEXIBILITY = 'flexibility',
  CARDIOVASCULAR = 'cardiovascular',
  EDUCATIONAL = 'educational',
  SPEECH = 'speech',
}

export enum ExerciseMediaType {
  TEXT = 'text',
  IMAGE = 'image',
  VIDEO = 'video',
  ANIMATION = 'animation',
  VR = 'vr',
}

export enum ExerciseLevel {
  BEGINNER = 'beginner',
  INTERMEDIATE = 'intermediate',
  ADVANCED = 'advanced',
}

export enum ExerciseIntensity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ _id: false })
class LocalizedStringList {
  @Prop({ type: [String], default: [] }) fr!: string[];
  @Prop({ type: [String], default: [] }) en!: string[];
}
const LocalizedStringListSchema = SchemaFactory.createForClass(LocalizedStringList);

@Schema({ _id: false })
class VrConfig {
  /** Devices compatibles : 'quest', 'webxr', 'pico'... */
  @Prop({ type: [String], default: ['webxr'] }) devices!: string[];
  /** Durée min/max en VR (secondes). */
  @Prop({ default: 60 }) minDurationSeconds!: number;
  @Prop({ default: 600 }) maxDurationSeconds!: number;
  /** Mouvements forts (déconseillé en post-AVC précoce). */
  @Prop({ default: false }) hasIntenseMovements!: boolean;
  /** Effets stroboscopiques (déconseillé en épilepsie). */
  @Prop({ default: false }) hasStrobeEffects!: boolean;
}
const VrConfigSchema = SchemaFactory.createForClass(VrConfig);

@Schema({ collection: 'exercises', timestamps: true })
export class Exercise {
  /** Code stable. */
  @Prop({ required: true, unique: true, uppercase: true })
  code!: string;

  @Prop({ type: LocalizedStringSchema, required: true })
  title!: LocalizedString;

  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  /** Maladies pour lesquelles cet exercice est pertinent. */
  @Prop({ type: [Types.ObjectId], ref: 'Disease', default: [], index: true })
  relatedDiseaseIds!: Types.ObjectId[];

  /** Tags fonctionnels (croisés avec disease.relatedExerciseTags). */
  @Prop({ type: [String], default: [], index: true })
  exerciseTags!: string[];

  @Prop({ type: String, enum: ExerciseCategory, required: true, index: true })
  category!: ExerciseCategory;

  @Prop({ type: String, enum: ExerciseMediaType, required: true })
  mediaType!: ExerciseMediaType;

  /** URL de la vidéo/image/animation. Pour VR : page de lancement WebXR. */
  @Prop({ type: String, default: null })
  mediaUrl?: string | null;

  @Prop({ type: String, default: null })
  thumbnailUrl?: string | null;

  @Prop({ required: true, min: 5 })
  durationSeconds!: number;

  @Prop({ type: String, enum: ExerciseIntensity, default: ExerciseIntensity.MEDIUM })
  intensity!: ExerciseIntensity;

  @Prop({ type: String, enum: ExerciseLevel, default: ExerciseLevel.BEGINNER })
  level!: ExerciseLevel;

  @Prop({ type: LocalizedStringListSchema, default: () => ({}) })
  instructions!: LocalizedStringList;

  /**
   * Tags de sécurité — utilisés par le SafetyGate.
   * Exemples :
   *   - 'vertigo_risk'    : exercice à risque si vertiges
   *   - 'high_impact'     : impact élevé (pas après prothèse récente)
   *   - 'requires_balance': nécessite équilibre (pas si hypotension)
   *   - 'cardio_intense'  : effort cardio intense
   */
  @Prop({ type: [String], default: [] })
  safetyTags!: string[];

  @Prop({ default: false, index: true })
  isVrEnabled!: boolean;

  @Prop({ type: VrConfigSchema, default: null })
  vrConfig?: VrConfig | null;

  /** Plan SaaS minimum requis pour accéder à cet exercice. */
  @Prop({ type: String, default: 'free' })
  requiredPlan!: string;

  @Prop({ default: true, index: true })
  isActive!: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdBy?: Types.ObjectId | null;
}

export const ExerciseSchema = SchemaFactory.createForClass(Exercise);
ExerciseSchema.index({ relatedDiseaseIds: 1, isActive: 1 });
ExerciseSchema.index({ category: 1, level: 1 });
ExerciseSchema.index({ 'title.fr': 'text', 'title.en': 'text' });
