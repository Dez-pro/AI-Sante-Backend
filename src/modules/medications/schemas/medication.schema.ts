import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type MedicationDocument = HydratedDocument<Medication>;

export enum MedicationSourceProvider {
  OPENFDA = 'openfda',     // FDA américaine (gratuit, officiel)
  ANSM = 'ansm',           // ANSM française (V2)
  WHO = 'who',             // OMS Essential Medicines List
  MANUAL = 'manual',       // Ajout admin manuel (médicaments locaux non couverts)
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ _id: false })
class MedicationSource {
  @Prop({ type: String, enum: MedicationSourceProvider, required: true })
  provider!: MedicationSourceProvider;

  /** Identifiant externe — ex: setid OpenFDA, code ANSM. */
  @Prop({ type: String, default: null }) externalId?: string | null;

  /** Lien vers la fiche officielle (notice). */
  @Prop({ type: String, default: null }) externalUrl?: string | null;

  /** Données brutes renvoyées par la source (ne pas exposer côté patient). */
  @Prop({ type: Object, default: null })
  rawPayload?: Record<string, unknown> | null;

  @Prop({ type: Date, default: () => new Date() })
  lastSyncedAt!: Date;
}
const MedicationSourceSchema = SchemaFactory.createForClass(MedicationSource);

@Schema({ _id: false })
class SafetyFlags {
  /** Vertiges connus (impact équilibre/VR). */
  @Prop({ default: false }) vertigoRisk!: boolean;
  /** Fatigue/somnolence (impact intensité exercice). */
  @Prop({ default: false }) fatigueRisk!: boolean;
  /** Hypotension orthostatique (impact passage debout, exercices d'équilibre). */
  @Prop({ default: false }) hypotensionRisk!: boolean;
  /** Hypoglycémie (impact effort prolongé). */
  @Prop({ default: false }) hypoglycemiaRisk!: boolean;
  /** Anticoagulant — risque hémorragique en cas de chute. */
  @Prop({ default: false }) bleedingRisk!: boolean;
  /** Cardiotoxicité ou trouble du rythme. */
  @Prop({ default: false }) cardiacRisk!: boolean;

  /** Temps de repos minimal après prise avant exercice (heures). 0 = pas de restriction. */
  @Prop({ default: 0 }) restHoursBeforeExercise!: number;
}
const SafetyFlagsSchema = SchemaFactory.createForClass(SafetyFlags);

@Schema({ collection: 'medications', timestamps: true })
export class Medication {
  /** Dénomination Commune Internationale (DCI/INN). Ex: PARACETAMOL. */
  @Prop({ required: true, uppercase: true, index: true })
  inn!: string;

  /** Nom commercial (marque) éventuel. Ex: "DAFALGAN". */
  @Prop({ type: String, default: null }) brandName?: string | null;

  /**
   * Libellés affichés côté patient.
   * Ex: { fr: "Paracétamol", en: "Paracetamol" }
   */
  @Prop({ type: LocalizedStringSchema, required: true })
  name!: LocalizedString;

  @Prop({ default: 'other' })
  category!: string;

  /**
   * Description courte (officielle, copiée depuis la source).
   * En V1 c'est ce qui vient d'OpenFDA en anglais.
   */
  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  /**
   * Effets indésirables OFFICIELS récupérés depuis la source.
   * JAMAIS écrits par notre équipe.
   * Le texte source est en anglais (OpenFDA) ; la version FR accessible est dans `narrativeFr`.
   */
  @Prop({ type: [String], default: [] })
  officialAdverseEffects!: string[];

  /**
   * Reformulation en français accessible (générée par IA en Sprint 5).
   * En V1 = null.
   */
  @Prop({ type: String, default: null })
  narrativeFr?: string | null;

  @Prop({ type: Date, default: null })
  narrativeGeneratedAt?: Date | null;

  /** Flags de sécurité pertinents pour le SafetyGate (extraits/déduits de la source). */
  @Prop({ type: SafetyFlagsSchema, default: () => ({}) })
  safetyFlags!: SafetyFlags;

  /** Interactions connues (codes INN d'autres médicaments). */
  @Prop({ type: [String], default: [] })
  interactions!: string[];

  /** Source officielle obligatoire pour traçabilité. */
  @Prop({ type: MedicationSourceSchema, required: true })
  source!: MedicationSource;

  /**
   * isActive=true : sélectionnable par les patients.
   * Par défaut false → workflow de validation admin obligatoire avant exposition.
   */
  @Prop({ default: false, index: true })
  isActive!: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  reviewedBy?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt?: Date | null;
}

export const MedicationSchema = SchemaFactory.createForClass(Medication);
MedicationSchema.index({ 'source.provider': 1, 'source.externalId': 1 }, { sparse: true });
MedicationSchema.index({ 'name.fr': 'text', 'name.en': 'text', inn: 'text', brandName: 'text' });
