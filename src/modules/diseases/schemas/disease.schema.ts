import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DiseaseDocument = HydratedDocument<Disease>;

export enum DiseaseCategory {
  NEUROLOGICAL = 'neurological',
  MUSCULOSKELETAL = 'musculoskeletal',
  CARDIOVASCULAR = 'cardiovascular',
  RESPIRATORY = 'respiratory',
  METABOLIC = 'metabolic',
  COGNITIVE = 'cognitive',
  POST_SURGICAL = 'post_surgical',
  ONCOLOGY = 'oncology',
  AUTOIMMUNE = 'autoimmune',
  INFECTIOUS = 'infectious',
  MENTAL_HEALTH = 'mental_health',
  PEDIATRIC = 'pediatric',
  OTHER = 'other',
}

export enum DiseaseSourceProvider {
  ICD11 = 'icd11',         // OMS — source officielle
  MANUAL = 'manual',       // Ajout admin manuel (médicaments locaux, etc.)
  CURATED = 'curated',     // Catalogue de démarrage curaté par l'équipe
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ _id: false })
class DiseaseSource {
  @Prop({ type: String, enum: DiseaseSourceProvider, required: true })
  provider!: DiseaseSourceProvider;

  /** Code ICD-11 officiel ou ID interne pour MANUAL. */
  @Prop({ type: String, default: null }) externalId?: string | null;

  /** URL de la fiche source pour traçabilité. */
  @Prop({ type: String, default: null }) externalUrl?: string | null;

  @Prop({ type: Date, default: () => new Date() })
  lastSyncedAt!: Date;
}
const DiseaseSourceSchema = SchemaFactory.createForClass(DiseaseSource);

@Schema({ collection: 'diseases', timestamps: true })
export class Disease {
  /**
   * Code interne stable (slug ou ICD-11 normalisé), ex: STROKE, ICD_8B20_0
   * Sert d'identifiant côté code applicatif.
   */
  @Prop({ required: true, unique: true, uppercase: true })
  code!: string;

  /**
   * Libellé patient (grand public) — affiché côté front.
   * Ex: { fr: "AVC", en: "Stroke" }
   */
  @Prop({ type: LocalizedStringSchema, required: true })
  patientLabel!: LocalizedString;

  /**
   * Libellé médical/technique officiel (ICD-11 ou autre).
   * Ex: "Cerebral infarction due to embolism of cerebral arteries"
   */
  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  technicalLabel!: LocalizedString;

  /**
   * Synonymes pour la recherche grand public.
   * Ex: ["avc", "attaque", "accident vasculaire", "ictus"]
   */
  @Prop({ type: [String], default: [], index: true })
  synonyms!: string[];

  @Prop({ type: String, enum: DiseaseCategory, required: true, index: true })
  category!: DiseaseCategory;

  /**
   * Description grand public (générée par IA en Sprint 5).
   * En V1 : peut être vide ou copie du technicalLabel.
   */
  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  /** Précautions générales liées à la rééducation. */
  @Prop({ type: [String], default: [] })
  rehabPrecautions!: string[];

  /** Tags fonctionnels pour cibler les exercices. */
  @Prop({ type: [String], default: [] })
  relatedExerciseTags!: string[];

  @Prop({ type: [String], default: ['mild', 'moderate', 'severe'] })
  severityLevels!: string[];

  /** Source officielle de la donnée (traçabilité). */
  @Prop({ type: DiseaseSourceSchema, required: true })
  source!: DiseaseSource;

  /**
   * isActive=true : la maladie est sélectionnable par les patients.
   * Par défaut false pour les imports automatiques (validation admin requise).
   * Le starter curaté est livré avec isActive=true.
   */
  @Prop({ default: false, index: true })
  isActive!: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdBy?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  reviewedBy?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt?: Date | null;
}

export const DiseaseSchema = SchemaFactory.createForClass(Disease);
DiseaseSchema.index({ category: 1, isActive: 1 });
DiseaseSchema.index({ 'source.provider': 1, 'source.externalId': 1 }, { sparse: true });
DiseaseSchema.index({
  'patientLabel.fr': 'text',
  'patientLabel.en': 'text',
  'technicalLabel.fr': 'text',
  'technicalLabel.en': 'text',
  synonyms: 'text',
});
