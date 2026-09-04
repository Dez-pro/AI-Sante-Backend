import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { tenantScopePlugin } from '@common/mongoose/tenant-scope.plugin';

export type RehabSessionDocument = HydratedDocument<RehabSession>;

export enum RehabSessionStatus {
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  ABANDONED = 'abandoned',
  BLOCKED_BY_SAFETY = 'blocked_by_safety',
  UNSATISFIED_RETRIED = 'unsatisfied_retried',
}

export enum SafetyDecision {
  ALLOW = 'allow',
  WARN = 'warn',
  BLOCK = 'block',
}

export enum SatisfactionLevel {
  SATISFIED = 'satisfied',     // 😊 Oui
  NEUTRAL = 'neutral',         // 😐 Bof
  UNSATISFIED = 'unsatisfied', // 😞 Non, je veux refaire
}

export enum ReviewPriority {
  STANDARD = 'standard',
  IMPORTANT = 'important',
  URGENT = 'urgent',
}

export enum DoctorVerdictStatus {
  CORRECT = 'correct',
  TO_IMPROVE = 'to_improve',
  INCORRECT = 'incorrect',
}

export enum SubmissionReason {
  MANUAL = 'manual',
  AUTO_HIGH_PAIN = 'auto_high_pain',
  AUTO_RECURRING_ABANDON = 'auto_recurring_abandon',
  AUTO_PATIENT_QUESTION = 'auto_patient_question',
  DOCTOR_REQUESTED = 'doctor_requested',
}

@Schema({ _id: false })
class SafetyWarning {
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) message!: string;
}
const SafetyWarningSchema = SchemaFactory.createForClass(SafetyWarning);

@Schema({ _id: false })
class SafetyGateResult {
  @Prop({ required: true }) passed!: boolean;
  @Prop({ type: String, enum: SafetyDecision, required: true })
  decision!: SafetyDecision;
  @Prop({ type: [SafetyWarningSchema], default: [] })
  warnings!: SafetyWarning[];
  @Prop({ type: String, default: null }) blockedReason?: string | null;
  @Prop({ type: [Types.ObjectId], default: [] })
  alternativeExerciseIds!: Types.ObjectId[];
  @Prop({ type: Date, default: () => new Date() })
  evaluatedAt!: Date;
}
const SafetyGateResultSchema = SchemaFactory.createForClass(SafetyGateResult);

@Schema({ _id: false })
class VrSessionData {
  @Prop() device?: string;
  @Prop() appVersion?: string;
  @Prop({ default: false }) immersiveMode!: boolean;
  @Prop({ default: 0 }) vrSessionDurationSeconds!: number;
  @Prop() vrSelfScore?: number;
}
const VrSessionDataSchema = SchemaFactory.createForClass(VrSessionData);

@Schema({ _id: false })
class DeviceInfo {
  @Prop() platform?: string;
  @Prop() userAgent?: string;
}
const DeviceInfoSchema = SchemaFactory.createForClass(DeviceInfo);

@Schema({ _id: false })
class VideoUpload {
  @Prop({ required: true }) storageKey!: string;
  @Prop({ required: true }) mimeType!: string;
  @Prop({ required: true }) sizeBytes!: number;
  @Prop({ default: 0 }) durationSeconds!: number;
  @Prop({ type: Date, required: true }) uploadedAt!: Date;
}
const VideoUploadSchema = SchemaFactory.createForClass(VideoUpload);

@Schema({ _id: false })
class DoctorVerdict {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  verdictBy!: Types.ObjectId;
  @Prop({ type: Date, required: true })
  verdictAt!: Date;
  @Prop({ type: String, enum: DoctorVerdictStatus, required: true })
  status!: DoctorVerdictStatus;
  @Prop({ type: String, default: null }) comment?: string | null;
  /** Recommandation pour la suite (texte libre, V1). */
  @Prop({ type: String, default: null }) nextRecommendation?: string | null;
}
const DoctorVerdictSchema = SchemaFactory.createForClass(DoctorVerdict);

@Schema({ collection: 'rehabSessions', timestamps: true })
export class RehabSession {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  patientId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Exercise', required: true, index: true })
  exerciseId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'RehabProgram', default: null })
  programId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, default: null })
  stageId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'Disease', required: true, index: true })
  diseaseId!: Types.ObjectId;

  @Prop({ type: Date, default: () => new Date() })
  startedAt!: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ default: 0 })
  durationSeconds!: number;

  @Prop({
    type: String,
    enum: RehabSessionStatus,
    default: RehabSessionStatus.IN_PROGRESS,
    index: true,
  })
  status!: RehabSessionStatus;

  // ─── Auto-évaluation patient ─────────────────────────────
  @Prop({ type: Number, default: null, min: 0, max: 10 })
  painLevel?: number | null;

  @Prop({ type: Number, default: null, min: 0, max: 10 })
  fatigueLevel?: number | null;

  @Prop({ type: Number, default: null, min: 0, max: 10 })
  satisfactionLevel?: number | null;

  /** Satisfaction qualitative en 3 niveaux (UX 😊/😐/😞). */
  @Prop({ type: String, enum: SatisfactionLevel, default: null })
  satisfaction?: SatisfactionLevel | null;

  /** Difficulté ressentie sur l'exercice. */
  @Prop({ type: String, enum: ['easy', 'medium', 'hard'], default: null })
  difficulty?: 'easy' | 'medium' | 'hard' | null;

  /** Pour reproduire le geste : oui / partiellement / non. */
  @Prop({ type: String, enum: ['yes', 'partial', 'no'], default: null })
  gestureReproduction?: 'yes' | 'partial' | 'no' | null;

  @Prop({ type: String, default: null })
  patientComment?: string | null;

  /** Question explicite au médecin (déclenche soumission auto). */
  @Prop({ type: String, default: null })
  patientQuestion?: string | null;

  // ─── Vidéo ───────────────────────────────────────────────
  @Prop({ type: VideoUploadSchema, default: null })
  video?: VideoUpload | null;

  // ─── Soumission au médecin ──────────────────────────────
  @Prop({ type: Boolean, default: false, index: true })
  submittedToDoctor!: boolean;

  @Prop({ type: Date, default: null })
  submittedToDoctorAt?: Date | null;

  @Prop({ type: String, enum: SubmissionReason, default: null })
  submissionReason?: SubmissionReason | null;

  /** Médecin destinataire (snapshot au moment de la soumission). */
  @Prop({ type: Types.ObjectId, ref: 'User', default: null, index: true })
  submittedToDoctorId?: Types.ObjectId | null;

  /** Priorité calculée pour la file d'attente médecin. */
  @Prop({ type: String, enum: ReviewPriority, default: null, index: true })
  reviewPriority?: ReviewPriority | null;

  @Prop({ type: DoctorVerdictSchema, default: null })
  doctorVerdict?: DoctorVerdict | null;

  // ─── Retry (insatisfaction) ─────────────────────────────
  /** Si cette session est une reprise (retry) d'une autre session insatisfaite. */
  @Prop({ type: Types.ObjectId, ref: 'RehabSession', default: null })
  retryOf?: Types.ObjectId | null;

  /** Si cette session a été reprise (retried), pointe vers la nouvelle. */
  @Prop({ type: Types.ObjectId, ref: 'RehabSession', default: null })
  retriedBy?: Types.ObjectId | null;

  // ─── SafetyGate & VR ────────────────────────────────────
  @Prop({ type: SafetyGateResultSchema, required: true })
  safetyGateResult!: SafetyGateResult;

  @Prop({ type: VrSessionDataSchema, default: null })
  vrData?: VrSessionData | null;

  @Prop({ type: DeviceInfoSchema, default: () => ({}) })
  deviceInfo!: DeviceInfo;
}

export const RehabSessionSchema = SchemaFactory.createForClass(RehabSession);
RehabSessionSchema.index({ patientId: 1, startedAt: -1 });
RehabSessionSchema.index({ patientId: 1, diseaseId: 1, status: 1 });
RehabSessionSchema.index({ organizationId: 1, startedAt: -1 });
RehabSessionSchema.index({ submittedToDoctorId: 1, submittedToDoctor: 1, reviewPriority: 1, submittedToDoctorAt: -1 });

RehabSessionSchema.plugin(tenantScopePlugin);
