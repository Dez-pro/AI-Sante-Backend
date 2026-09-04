import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PlanDocument = HydratedDocument<Plan>;

export enum PlanCode {
  FREE = 'free',
  PREMIUM_PATIENT = 'premium_patient',
  PRO_MEDECIN = 'pro_medecin',
  CENTRE = 'centre',
}

@Schema({ _id: false })
class LocalizedString {
  @Prop() fr?: string;
  @Prop() en?: string;
}
const LocalizedStringSchema = SchemaFactory.createForClass(LocalizedString);

@Schema({ _id: false })
class PlanFeatures {
  /** Messagerie patient ↔ médecin. */
  @Prop({ default: false }) messaging!: boolean;
  /** Accès aux exercices VR. */
  @Prop({ default: false }) vrAccess!: boolean;
  /** Coach IA actif (messages déclenchés + récap hebdo). */
  @Prop({ default: false }) coachAI!: boolean;
  /** Reformulation IA des notices médicaments. */
  @Prop({ default: true }) medicalNarrative!: boolean;
  /** Rapports analytics avancés (tendances, comparaisons). */
  @Prop({ default: false }) advancedAnalytics!: boolean;
  /** Soumission vidéo au médecin. */
  @Prop({ default: false }) videoSubmissions!: boolean;
  /** Médecin peut accepter des patients sur la plateforme. */
  @Prop({ default: false }) acceptPatients!: boolean;
  /** Multi-utilisateurs (centre/clinique). */
  @Prop({ default: false }) multipleUsers!: boolean;
}
const PlanFeaturesSchema = SchemaFactory.createForClass(PlanFeatures);

@Schema({ _id: false })
class PlanLimits {
  /** Max sessions de rééducation par mois (Infinity = pas de limite côté schéma → on stocke -1). */
  @Prop({ default: -1 }) maxRehabSessionsPerMonth!: number;
  /** Max rendez-vous par mois pour le patient. */
  @Prop({ default: -1 }) maxAppointmentsPerMonth!: number;
  /** Max reformulations IA générées par mois. */
  @Prop({ default: -1 }) maxNarrativesPerMonth!: number;
  /** Max messages envoyés par mois. */
  @Prop({ default: -1 }) maxMessagesPerMonth!: number;
  /** Max patients suivis par un médecin (plan pro_medecin). */
  @Prop({ default: -1 }) maxPatientsPerDoctor!: number;
  /** Max médecins membres pour une organisation (centre). */
  @Prop({ default: -1 }) maxDoctorsPerOrg!: number;
  /** Historique consultable (en jours). */
  @Prop({ default: 90 }) historyDays!: number;
}
const PlanLimitsSchema = SchemaFactory.createForClass(PlanLimits);

@Schema({ collection: 'plans', timestamps: true })
export class Plan {
  @Prop({ type: String, enum: PlanCode, required: true, unique: true })
  code!: PlanCode;

  @Prop({ type: LocalizedStringSchema, required: true })
  name!: LocalizedString;

  @Prop({ type: LocalizedStringSchema, default: () => ({}) })
  description!: LocalizedString;

  /** Prix mensuel par devise. */
  @Prop({ type: Object, default: { XOF: 0, EUR: 0, USD: 0 } })
  priceMonthly!: Record<string, number>;

  @Prop({ type: Object, default: { XOF: 0, EUR: 0, USD: 0 } })
  priceYearly!: Record<string, number>;

  @Prop({ type: PlanFeaturesSchema, default: () => ({}) })
  features!: PlanFeatures;

  @Prop({ type: PlanLimitsSchema, default: () => ({}) })
  limits!: PlanLimits;

  /** Tag public : "Pour les patients", "Pour les médecins", "Pour les structures". */
  @Prop({ type: String, enum: ['patient', 'doctor', 'organization'], required: true })
  audience!: 'patient' | 'doctor' | 'organization';

  @Prop({ default: true })
  isActive!: boolean;

  /** Ordre d'affichage dans la grille de tarification. */
  @Prop({ default: 0 })
  displayOrder!: number;
}

export const PlanSchema = SchemaFactory.createForClass(Plan);
