import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MedicationLog,
  MedicationLogDocument,
  MedicationLogStatus,
} from '@modules/treatments/schemas/medication-log.schema';
import {
  Treatment,
  TreatmentDocument,
} from '@modules/treatments/schemas/treatment.schema';
import {
  Medication,
  MedicationDocument,
} from '@modules/medications/schemas/medication.schema';
import { ExerciseDocument } from '../schemas/exercise.schema';
import {
  RehabSession,
  RehabSessionDocument,
  RehabSessionStatus,
  SafetyDecision,
} from '../schemas/rehab-session.schema';

export interface SafetyEvaluationInput {
  patientId: Types.ObjectId | string;
  exercise: ExerciseDocument;
}

export interface SafetyEvaluationResult {
  passed: boolean;
  decision: SafetyDecision;
  warnings: Array<{ code: string; message: string }>;
  blockedReason: string | null;
  alternativeExerciseIds: Types.ObjectId[];
}

/**
 * SafetyGate — moteur de règles métier qui évalue la sécurité d'un exercice
 * AVANT son lancement. Ne génère JAMAIS de diagnostic — uniquement des
 * alertes de prudence basées sur des règles explicables.
 *
 * Règles V1 (extensibles) :
 *   R1 — Médicament récent avec restHoursBeforeExercise → BLOCK si délai non écoulé
 *   R2 — Médicament vertigoRisk + exercice safetyTags="vertigo_risk" → WARN
 *   R3 — Médicament hypotensionRisk + exercice "requires_balance" → WARN
 *   R4 — Médicament bleedingRisk + exercice "high_impact" → BLOCK
 *   R5 — Médicament cardiacRisk + exercice "cardio_intense" → WARN
 *   R6 — 3 sessions consécutives painLevel >= 8 → WARN
 *   R7 — Dernière session fatigueLevel >= 9 < 4h → WARN
 *   R8 — Exercice VR + médicament vertigoRisk → BLOCK
 */
@Injectable()
export class SafetyGateService {
  private readonly logger = new Logger(SafetyGateService.name);

  constructor(
    @InjectModel(Treatment.name)
    private readonly treatmentModel: Model<TreatmentDocument>,
    @InjectModel(MedicationLog.name)
    private readonly logModel: Model<MedicationLogDocument>,
    @InjectModel(Medication.name)
    private readonly medModel: Model<MedicationDocument>,
    @InjectModel(RehabSession.name)
    private readonly sessionModel: Model<RehabSessionDocument>,
  ) {}

  async evaluate(input: SafetyEvaluationInput): Promise<SafetyEvaluationResult> {
    const warnings: Array<{ code: string; message: string }> = [];
    let decision: SafetyDecision = SafetyDecision.ALLOW as SafetyDecision;
    let blockedReason: string | null = null;

    const setDecision = (d: SafetyDecision) => {
      // ordre de gravité : ALLOW < WARN < BLOCK
      const order = {
        [SafetyDecision.ALLOW]: 0,
        [SafetyDecision.WARN]: 1,
        [SafetyDecision.BLOCK]: 2,
      };
      if (order[d] > order[decision]) decision = d;
    };

    // ─── Charger le contexte patient ────────────────────────────
    const activeTreatments = await this.treatmentModel
      .find({ patientId: input.patientId, isActive: true })
      .populate<{ medicationId: MedicationDocument }>('medicationId')
      .exec();

    // Logs des 24 dernières heures avec statut "taken"
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentLogs = await this.logModel
      .find({
        patientId: input.patientId,
        takenAt: { $gte: since24h },
        status: MedicationLogStatus.TAKEN,
      })
      .sort({ takenAt: -1 })
      .exec();

    // Sessions récentes (7 derniers jours)
    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const recentSessions = await this.sessionModel
      .find({
        patientId: input.patientId,
        status: RehabSessionStatus.COMPLETED,
        completedAt: { $gte: since7d },
      })
      .sort({ completedAt: -1 })
      .limit(10)
      .exec();

    const exTags = new Set(input.exercise.safetyTags ?? []);

    // ─── R1 : délai après prise de médicament (restHoursBeforeExercise) ─
    for (const log of recentLogs) {
      const treatment = activeTreatments.find(
        (t) => String(t._id) === String(log.treatmentId),
      );
      const med = treatment?.medicationId as MedicationDocument | undefined;
      if (!med?.safetyFlags) continue;

      const restHours = med.safetyFlags.restHoursBeforeExercise ?? 0;
      if (restHours > 0) {
        const elapsedMs = Date.now() - log.takenAt.getTime();
        const elapsedHours = elapsedMs / (60 * 60 * 1000);
        if (elapsedHours < restHours) {
          setDecision(SafetyDecision.BLOCK);
          const remaining = Math.ceil(restHours - elapsedHours);
          blockedReason = `Votre traitement ${
            med.name?.fr ?? med.inn
          } nécessite ${restHours}h de repos après prise. Attendez encore ~${remaining}h.`;
          warnings.push({
            code: 'medication_rest_required',
            message: blockedReason,
          });
        }
      }

      // ─── R2 : vertigoRisk + safetyTags ─────────────────────
      if (med.safetyFlags.vertigoRisk && exTags.has('vertigo_risk')) {
        setDecision(SafetyDecision.WARN);
        warnings.push({
          code: 'medication_vertigo_risk',
          message: `Votre traitement ${
            med.name?.fr ?? med.inn
          } peut provoquer des vertiges. Soyez prudent durant cet exercice.`,
        });
      }

      // ─── R3 : hypotensionRisk + requires_balance ───────────
      if (
        med.safetyFlags.hypotensionRisk &&
        (exTags.has('requires_balance') || exTags.has('vertigo_risk'))
      ) {
        setDecision(SafetyDecision.WARN);
        warnings.push({
          code: 'medication_hypotension_risk',
          message: `Votre traitement peut faire baisser la tension. Levez-vous lentement et faites les transitions doucement.`,
        });
      }

      // ─── R4 : bleedingRisk + high_impact ──────────────────
      if (med.safetyFlags.bleedingRisk && exTags.has('high_impact')) {
        setDecision(SafetyDecision.BLOCK);
        blockedReason = `Cet exercice à impact élevé est déconseillé avec votre traitement anticoagulant (risque de saignement en cas de chute).`;
        warnings.push({
          code: 'medication_bleeding_risk',
          message: blockedReason,
        });
      }

      // ─── R5 : cardiacRisk + cardio_intense ────────────────
      if (med.safetyFlags.cardiacRisk && exTags.has('cardio_intense')) {
        setDecision(SafetyDecision.WARN);
        warnings.push({
          code: 'medication_cardiac_risk',
          message: `Effort cardio intense avec un traitement cardiaque : surveillez votre rythme et arrêtez en cas de gêne.`,
        });
      }

      // ─── R8 : VR + vertigoRisk → BLOCK ────────────────────
      if (input.exercise.isVrEnabled && med.safetyFlags.vertigoRisk) {
        setDecision(SafetyDecision.BLOCK);
        blockedReason = `Le mode VR est déconseillé avec votre traitement actuel (risque de vertiges).`;
        warnings.push({
          code: 'vr_with_vertigo_medication',
          message: blockedReason,
        });
      }
    }

    // ─── R6 : 3 sessions récentes consécutives douleur >=8 ─────
    const recentPains = recentSessions
      .slice(0, 3)
      .map((s) => s.painLevel)
      .filter((p): p is number => typeof p === 'number');
    if (recentPains.length >= 3 && recentPains.every((p) => p >= 8)) {
      setDecision(SafetyDecision.WARN);
      warnings.push({
        code: 'recurring_high_pain',
        message: `Vous avez signalé une douleur élevée lors des 3 dernières sessions. Parlez-en à votre médecin avant de continuer.`,
      });
    }

    // ─── R7 : dernière session fatigue >=9 il y a < 4h ────────
    const lastSession = recentSessions[0];
    if (
      lastSession?.fatigueLevel != null &&
      lastSession.fatigueLevel >= 9 &&
      lastSession.completedAt &&
      Date.now() - lastSession.completedAt.getTime() < 4 * 60 * 60 * 1000
    ) {
      setDecision(SafetyDecision.WARN);
      warnings.push({
        code: 'recent_high_fatigue',
        message: `Votre dernière session a indiqué une fatigue importante. Reposez-vous suffisamment avant un nouvel exercice.`,
      });
    }

    // ─── R8bis : VR avec hasStrobeEffects + épilepsie (à venir avec patientDiseases) ──
    // (pour l'instant on s'appuie sur les safety tags de l'exercice)
    if (input.exercise.isVrEnabled && input.exercise.vrConfig?.hasStrobeEffects) {
      warnings.push({
        code: 'vr_strobe_warning',
        message:
          'Cet exercice contient des effets visuels intenses. Si vous êtes sensible à la photosensibilité, abstenez-vous.',
      });
      setDecision(SafetyDecision.WARN);
    }

    const passed = decision !== SafetyDecision.BLOCK;
    return {
      passed,
      decision,
      warnings,
      blockedReason: passed ? null : blockedReason,
      alternativeExerciseIds: [], // Sera enrichi par RehabService si block
    };
  }
}
