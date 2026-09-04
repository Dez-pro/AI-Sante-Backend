import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type CoachMessageDocument = HydratedDocument<CoachMessage>;

export enum CoachMessageType {
  WEEKLY_RECAP = 'weekly_recap',
  STREAK_MILESTONE = 'streak_milestone',
  STAGE_UNLOCKED = 'stage_unlocked',
  PROGRAM_COMPLETED = 'program_completed',
  HIGH_PAIN_SUPPORT = 'high_pain_support',
  RECURRING_ABANDON_SUPPORT = 'recurring_abandon_support',
  COMEBACK_AFTER_INACTIVITY = 'comeback_after_inactivity',
  INACTIVITY_REMINDER_3D = 'inactivity_reminder_3d',
  INACTIVITY_REMINDER_7D = 'inactivity_reminder_7d',
  INACTIVITY_ALERT_14D = 'inactivity_alert_14d',
  VERDICT_ENCOURAGEMENT = 'verdict_encouragement',
}

export enum CoachMessageTone {
  CELEBRATION = 'celebration',
  ENCOURAGEMENT = 'encouragement',
  EMPATHY = 'empathy',
  REMINDER = 'reminder',
  INFORMATIVE = 'informative',
}

@Schema({ collection: 'coachMessages', timestamps: { createdAt: 'generatedAt', updatedAt: false } })
export class CoachMessage {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: String, enum: CoachMessageType, required: true, index: true })
  type!: CoachMessageType;

  @Prop({ type: String, enum: CoachMessageTone, required: true })
  tone!: CoachMessageTone;

  /** Texte généré par l'IA (déjà en FR accessible). */
  @Prop({ required: true })
  text!: string;

  /** Contexte synthétique utilisé pour la génération (audit). */
  @Prop({ type: Object, default: {} })
  context!: Record<string, unknown>;

  /** Provider/model qui a généré le message. */
  @Prop()
  llmProvider?: string;

  @Prop()
  llmModel?: string;

  @Prop({ default: 0 })
  tokensIn!: number;

  @Prop({ default: 0 })
  tokensOut!: number;

  @Prop({ type: Date, default: null, index: true })
  acknowledgedAt?: Date | null;

  /** Pour le récap hebdo qui peut absorber des événements récents. */
  @Prop({ type: [String], default: [] })
  mergedEventTypes!: string[];
}

export const CoachMessageSchema = SchemaFactory.createForClass(CoachMessage);
CoachMessageSchema.index({ patientId: 1, generatedAt: -1 });
CoachMessageSchema.index({ patientId: 1, type: 1, generatedAt: -1 });
CoachMessageSchema.index({ patientId: 1, acknowledgedAt: 1, generatedAt: -1 });
