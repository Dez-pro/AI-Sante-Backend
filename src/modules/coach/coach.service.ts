import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { runWithRequestContext } from '@common/context/request-context';
import { AuditService } from '@modules/audit/audit.service';
import { LlmService } from '@modules/llm/llm.service';
import { NotificationsService } from '@modules/notifications/notifications.service';
import {
  NotificationChannel,
  NotificationSeverity,
} from '@modules/notifications/schemas/notification.schema';
import {
  RehabSession,
  RehabSessionDocument,
  RehabSessionStatus,
} from '@modules/rehab/schemas/rehab-session.schema';
import { User, UserDocument } from '@modules/users/schemas/user.schema';
import { UsersService } from '@modules/users/users.service';
import {
  COACH_PROMPT_BUILDERS,
  COACH_SYSTEM_PROMPT,
  CoachPromptContext,
} from './coach.prompts';
import {
  CoachMessage,
  CoachMessageDocument,
  CoachMessageType,
} from './schemas/coach-message.schema';

// Constantes anti-spam
const MIN_HOURS_BETWEEN_SAME_TYPE = 24;
const STREAK_MILESTONES = [3, 7, 14, 30, 60, 90];
const MAX_MESSAGE_LENGTH = 500;
const MIN_MESSAGE_LENGTH = 30;

@Injectable()
export class CoachService {
  private readonly logger = new Logger(CoachService.name);

  constructor(
    @InjectModel(CoachMessage.name)
    private readonly coachModel: Model<CoachMessageDocument>,
    @InjectModel(RehabSession.name)
    private readonly sessionModel: Model<RehabSessionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly llm: LlmService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
  ) {}

  // ─── API publique pour les patients ────────────────────────
  async list(patientId: string | Types.ObjectId, limit = 30) {
    return this.coachModel
      .find({ patientId })
      .sort({ generatedAt: -1 })
      .limit(limit)
      .exec();
  }

  async countUnacknowledged(patientId: string | Types.ObjectId) {
    return this.coachModel.countDocuments({ patientId, acknowledgedAt: null });
  }

  async acknowledge(id: string, patientId: string | Types.ObjectId) {
    await this.coachModel.updateOne(
      { _id: id, patientId, acknowledgedAt: null },
      { acknowledgedAt: new Date() },
    );
  }

  // ─── Hook : appelé après chaque completeSession ────────────
  async afterSessionCompleted(
    patientId: string | Types.ObjectId,
    sessionContext: {
      painLevel?: number | null;
      programId?: Types.ObjectId | null;
      stageId?: Types.ObjectId | null;
      stageJustCompleted?: boolean;
      programJustCompleted?: boolean;
      stageName?: string;
      programName?: string;
    },
  ): Promise<void> {
    // 1. Comeback après inactivité
    const daysSinceLast = await this.daysSinceLastSession(patientId, true);
    if (daysSinceLast !== null && daysSinceLast >= 7) {
      await this.triggerIfNotRecent(patientId, CoachMessageType.COMEBACK_AFTER_INACTIVITY, {
        daysSinceLastSession: daysSinceLast,
      });
    }

    // 2. Streak milestone
    const streak = await this.computeCurrentStreak(patientId);
    if (streak > 0 && STREAK_MILESTONES.includes(streak)) {
      await this.triggerIfNotRecent(patientId, CoachMessageType.STREAK_MILESTONE, {
        streakDays: streak,
      });
    }

    // 3. Douleur élevée récurrente
    if (sessionContext.painLevel != null && sessionContext.painLevel >= 7) {
      const recentHighPain = await this.countRecentHighPain(patientId);
      if (recentHighPain >= 3) {
        await this.triggerIfNotRecent(patientId, CoachMessageType.HIGH_PAIN_SUPPORT, {
          lastPainLevel: sessionContext.painLevel,
        });
      }
    }

    // 4. Étape débloquée (sauf si le programme est terminé — alors PROGRAM_COMPLETED prime)
    if (sessionContext.stageJustCompleted && !sessionContext.programJustCompleted) {
      await this.triggerIfNotRecent(patientId, CoachMessageType.STAGE_UNLOCKED, {
        stageName: sessionContext.stageName,
        programName: sessionContext.programName,
      });
    }

    // 5. Programme terminé (prioritaire sur stage_unlocked)
    if (sessionContext.programJustCompleted) {
      await this.triggerIfNotRecent(patientId, CoachMessageType.PROGRAM_COMPLETED, {
        programName: sessionContext.programName,
      });
    }
  }

  async afterAbandonRecurring(
    patientId: string | Types.ObjectId,
    abandonsCount: number,
  ): Promise<void> {
    await this.triggerIfNotRecent(
      patientId,
      CoachMessageType.RECURRING_ABANDON_SUPPORT,
      { recentAbandonsCount: abandonsCount },
    );
  }

  async afterPositiveVerdict(patientId: string | Types.ObjectId): Promise<void> {
    await this.triggerIfNotRecent(
      patientId,
      CoachMessageType.VERDICT_ENCOURAGEMENT,
      {},
    );
  }

  // ─── CRONs ────────────────────────────────────────────────
  /**
   * Récap hebdomadaire — chaque dimanche 19h00 UTC.
   * Cible les patients ayant fait au moins 1 session dans la semaine.
   */
  @Cron(CronExpression.EVERY_WEEK, {
    timeZone: 'UTC',
    name: 'coach-weekly-recap',
  })
  async runWeeklyRecap(): Promise<void> {
    this.logger.log('Coach weekly recap cron started.');
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Patients actifs cette semaine
    const activePatientIds = (await this.sessionModel
      .distinct('patientId', {
        startedAt: { $gte: since },
        status: RehabSessionStatus.COMPLETED,
      } as any)
      .exec()) as Types.ObjectId[];

    this.logger.log(`Weekly recap : ${activePatientIds.length} patient(s) actif(s) cette semaine.`);

    for (const patientId of activePatientIds) {
      try {
        const context = await this.buildWeeklyContext(patientId);
        await this.runAsSystem(patientId, () =>
          this.generateAndStore(patientId, CoachMessageType.WEEKLY_RECAP, context),
        );
      } catch (err) {
        this.logger.error(
          `Weekly recap failed for ${patientId}: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
    }
  }

  /**
   * Relances d'inactivité — chaque jour à 10h00 UTC.
   * Cible : patients sans session depuis 3 / 7 / 14 jours.
   */
  @Cron('0 10 * * *', { timeZone: 'UTC', name: 'coach-inactivity' })
  async runInactivityCheck(): Promise<void> {
    this.logger.log('Coach inactivity cron started.');
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    // On regarde tous les patients ayant fait au moins 1 session par le passé
    const patients = await this.userModel
      .find({ role: 'patient', deletedAt: null })
      .select('_id')
      .lean()
      .exec();

    for (const p of patients) {
      try {
        const last = await this.sessionModel
          .findOne(
            { patientId: p._id, status: { $in: [RehabSessionStatus.COMPLETED, RehabSessionStatus.ABANDONED] } },
            null,
            { bypassTenant: true },
          )
          .sort({ startedAt: -1 })
          .select('startedAt')
          .lean()
          .exec();
        if (!last) continue; // jamais commencé, pas de relance

        const days = Math.floor((now - new Date(last.startedAt).getTime()) / day);

        let type: CoachMessageType | null = null;
        if (days >= 14) type = CoachMessageType.INACTIVITY_ALERT_14D;
        else if (days >= 7) type = CoachMessageType.INACTIVITY_REMINDER_7D;
        else if (days >= 3) type = CoachMessageType.INACTIVITY_REMINDER_3D;

        if (type) {
          await this.runAsSystem(p._id, () =>
            this.triggerIfNotRecent(p._id, type!, { daysSinceLastSession: days }),
          );
          // Au-delà de 7 jours, on alerte aussi le médecin référent
          if (days >= 7) {
            await this.maybeAlertDoctorOfInactivity(p._id, days);
          }
        }
      } catch (err) {
        this.logger.error(
          `Inactivity check failed for ${p._id}: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
    }
  }

  // ─── Génération + stockage ────────────────────────────────
  private async triggerIfNotRecent(
    patientId: string | Types.ObjectId,
    type: CoachMessageType,
    context: CoachPromptContext,
  ): Promise<void> {
    // Anti-spam : pas le même type 2x en moins de 24h
    const since = new Date(Date.now() - MIN_HOURS_BETWEEN_SAME_TYPE * 60 * 60 * 1000);
    const recent = await this.coachModel
      .findOne({ patientId, type, generatedAt: { $gte: since } })
      .lean();
    if (recent) {
      this.logger.debug(
        `Skipping coach ${type} for ${patientId} (already sent in last 24h).`,
      );
      return;
    }

    await this.generateAndStore(patientId, type, context);
  }

  private async generateAndStore(
    patientId: string | Types.ObjectId,
    type: CoachMessageType,
    context: CoachPromptContext,
  ): Promise<void> {
    const builder = COACH_PROMPT_BUILDERS[type];
    if (!builder) {
      this.logger.warn(`No prompt builder for coach type ${type}`);
      return;
    }
    const { userPrompt, tone } = builder(context);

    try {
      const result = await this.llm.complete({
        systemPrompt: COACH_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
        temperature: 0.6,
        maxTokens: 200,
      });

      const text = this.validateAndClean(result.text);
      if (!text) {
        this.logger.warn(`Coach message for ${type} failed validation. Skipping.`);
        return;
      }

      const message = await this.coachModel.create({
        patientId: new Types.ObjectId(String(patientId)),
        type,
        tone,
        text,
        context: context as Record<string, unknown>,
        llmProvider: result.provider,
        llmModel: result.model,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      });

      // Notif in-app
      await this.notifications.send({
        userId: patientId,
        type: `coach.${type}`,
        severity: NotificationSeverity.INFO,
        channels: [NotificationChannel.IN_APP],
        title: { fr: this.titleForType(type) },
        body: { fr: text.slice(0, 140) },
        data: { coachMessageId: String(message._id), coachType: type },
      });

      await this.audit.log({
        action: 'coach.message.generate',
        targetType: 'coachMessage',
        targetId: message._id as Types.ObjectId,
        payload: {
          type,
          tone,
          provider: result.provider,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
        },
      });

      this.logger.log(
        `Coach message [${type}] generated for patient ${patientId} via ${result.provider}/${result.model}`,
      );
    } catch (err) {
      this.logger.error(
        `Coach generation failed for ${type}/${patientId}: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }

  /**
   * Validation simple : longueur + patterns interdits hérités du Sprint 5A.
   */
  private validateAndClean(text: string): string | null {
    const cleaned = text.trim();
    if (cleaned.length < MIN_MESSAGE_LENGTH || cleaned.length > MAX_MESSAGE_LENGTH) {
      return null;
    }
    const forbidden = [
      /\bvous devez (prendre|arrêter|augmenter|diminuer)/i,
      /\bje recommande (de|que)/i,
      /\bje vous prescris/i,
      /\b\d+\s*(mg|g|ml|mcg)\b/i,
    ];
    if (forbidden.some((p) => p.test(cleaned))) return null;
    return cleaned;
  }

  private titleForType(type: CoachMessageType): string {
    const titles: Record<CoachMessageType, string> = {
      [CoachMessageType.WEEKLY_RECAP]: 'Votre semaine en bref',
      [CoachMessageType.STREAK_MILESTONE]: 'Belle régularité !',
      [CoachMessageType.STAGE_UNLOCKED]: 'Nouvelle étape débloquée',
      [CoachMessageType.PROGRAM_COMPLETED]: 'Programme terminé !',
      [CoachMessageType.HIGH_PAIN_SUPPORT]: 'Un mot de votre coach',
      [CoachMessageType.RECURRING_ABANDON_SUPPORT]: 'Un mot de votre coach',
      [CoachMessageType.COMEBACK_AFTER_INACTIVITY]: 'Content de vous revoir',
      [CoachMessageType.INACTIVITY_REMINDER_3D]: 'Petit rappel bienveillant',
      [CoachMessageType.INACTIVITY_REMINDER_7D]: 'On ne vous oublie pas',
      [CoachMessageType.INACTIVITY_ALERT_14D]: 'Comment allez-vous ?',
      [CoachMessageType.VERDICT_ENCOURAGEMENT]: 'Continuez sur cette lancée',
    };
    return titles[type] ?? 'Coach AI-Santé';
  }

  // ─── Notification médecin (inactivité prolongée) ─────────
  /**
   * Alerte le médecin référent si le patient devient inactif depuis 7+ jours,
   * avec anti-spam : pas plus d'1 alerte par seuil (7/14) et par patient/7 jours.
   */
  private async maybeAlertDoctorOfInactivity(
    patientId: Types.ObjectId,
    daysSinceLast: number,
  ): Promise<void> {
    try {
      const doctorId = await this.users.getReferringDoctorId(patientId);
      if (!doctorId) return;

      const tier: 7 | 14 = daysSinceLast >= 14 ? 14 : 7;
      const notifType = `doctor.patient.inactivity_${tier}d`;

      // Anti-spam : pas plus d'1 alerte de ce tier pour ce patient sur les 7 derniers jours.
      const existing = await this.notifications.findRecentByCriteria({
        userId: doctorId,
        type: notifType,
        dataMatch: { patientId: String(patientId) },
        sinceMs: 7 * 24 * 60 * 60 * 1000,
      });
      if (existing) {
        this.logger.debug(
          `Skip doctor inactivity alert (${tier}d) for patient=${patientId} → already sent <7d ago.`,
        );
        return;
      }

      const patient = await this.userModel
        .findById(patientId)
        .select('firstName lastName phoneE164')
        .lean();
      const patientName = patient
        ? `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || 'votre patient'
        : 'votre patient';

      await this.notifications.send({
        userId: doctorId,
        type: notifType,
        severity:
          tier === 14
            ? NotificationSeverity.URGENT
            : NotificationSeverity.WARNING,
        channels:
          tier === 14
            ? [
                NotificationChannel.IN_APP,
                NotificationChannel.EMAIL,
                NotificationChannel.SMS,
                NotificationChannel.PUSH,
              ]
            : [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        title: {
          fr:
            tier === 14
              ? `Patient inactif depuis 14+ jours`
              : `Patient inactif depuis 7+ jours`,
        },
        body: {
          fr:
            tier === 14
              ? `${patientName} n'a fait aucune session depuis ${daysSinceLast} jours. Un suivi peut être pertinent.`
              : `${patientName} a interrompu sa rééducation depuis ${daysSinceLast} jours.`,
        },
        data: {
          patientId: String(patientId),
          daysSinceLast,
          tier,
        },
      });

      await this.audit.log({
        action: 'doctor.patient.inactivity_alert',
        actorId: null,
        actorRole: 'system',
        targetType: 'user',
        targetId: doctorId,
        payload: { patientId: String(patientId), daysSinceLast, tier },
      });

      this.logger.log(
        `Inactivity alert (${tier}d) sent to doctor=${doctorId} for patient=${patientId}.`,
      );
    } catch (err) {
      this.logger.error(
        `maybeAlertDoctorOfInactivity failed for patient=${patientId}: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }

  // ─── Helpers de contexte ──────────────────────────────────
  private async daysSinceLastSession(
    patientId: string | Types.ObjectId,
    excludeCurrent = false,
  ): Promise<number | null> {
    const sessions = await this.sessionModel
      .find({
        patientId,
        status: { $in: [RehabSessionStatus.COMPLETED, RehabSessionStatus.ABANDONED] },
      })
      .sort({ startedAt: -1 })
      .limit(2)
      .select('startedAt')
      .lean()
      .exec();
    if (sessions.length === 0) return null;
    const reference = excludeCurrent && sessions.length > 1 ? sessions[1] : sessions[0];
    if (excludeCurrent && sessions.length < 2) return null;
    const elapsed = Date.now() - new Date(reference.startedAt).getTime();
    return Math.floor(elapsed / (24 * 60 * 60 * 1000));
  }

  private async computeCurrentStreak(
    patientId: string | Types.ObjectId,
  ): Promise<number> {
    const recent = await this.sessionModel
      .find({ patientId, status: RehabSessionStatus.COMPLETED })
      .sort({ startedAt: -1 })
      .limit(100)
      .select('startedAt')
      .lean()
      .exec();
    if (recent.length === 0) return 0;

    const days = new Set<string>();
    for (const s of recent) {
      const d = new Date(s.startedAt);
      d.setHours(0, 0, 0, 0);
      days.add(d.toISOString().slice(0, 10));
    }
    let streak = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = today.toISOString().slice(0, 10);
    // On démarre le streak si aujourd'hui ou hier (tolérance 1 jour)
    if (!days.has(todayKey)) {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      if (!days.has(y.toISOString().slice(0, 10))) return 0;
      today.setDate(today.getDate() - 1);
    }
    while (days.has(today.toISOString().slice(0, 10))) {
      streak++;
      today.setDate(today.getDate() - 1);
    }
    return streak;
  }

  private async countRecentHighPain(
    patientId: string | Types.ObjectId,
  ): Promise<number> {
    const sessions = await this.sessionModel
      .find({ patientId, status: RehabSessionStatus.COMPLETED })
      .sort({ startedAt: -1 })
      .limit(3)
      .select('painLevel')
      .lean()
      .exec();
    return sessions.filter((s) => (s.painLevel ?? 0) >= 7).length;
  }

  private async buildWeeklyContext(
    patientId: string | Types.ObjectId,
  ): Promise<CoachPromptContext> {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const sessionsThisWeek = await this.sessionModel
      .find(
        {
          patientId,
          startedAt: { $gte: since },
          status: { $in: [RehabSessionStatus.COMPLETED, RehabSessionStatus.ABANDONED] },
        },
        null,
        { bypassTenant: true },
      )
      .select('status painLevel startedAt')
      .lean()
      .exec();
    const completed = sessionsThisWeek.filter(
      (s) => s.status === RehabSessionStatus.COMPLETED,
    );
    const regularityPercent =
      sessionsThisWeek.length === 0
        ? 0
        : Math.round((completed.length / sessionsThisWeek.length) * 100);

    // Tendance douleur : compare moyenne semaine actuelle vs semaine précédente
    const prevSince = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const prevSessions = await this.sessionModel
      .find(
        {
          patientId,
          startedAt: { $gte: prevSince, $lt: since },
          status: RehabSessionStatus.COMPLETED,
        },
        null,
        { bypassTenant: true },
      )
      .select('painLevel')
      .lean()
      .exec();
    const avg = (arr: { painLevel?: number | null }[]) => {
      const vals = arr
        .map((s) => s.painLevel)
        .filter((p): p is number => typeof p === 'number');
      return vals.length === 0 ? null : vals.reduce((a, b) => a + b, 0) / vals.length;
    };
    const currentAvg = avg(completed);
    const prevAvg = avg(prevSessions);
    let painTrend: 'improving' | 'stable' | 'worsening' = 'stable';
    if (currentAvg != null && prevAvg != null) {
      if (currentAvg < prevAvg - 0.5) painTrend = 'improving';
      else if (currentAvg > prevAvg + 0.5) painTrend = 'worsening';
    }

    return {
      weekSessionsCount: completed.length,
      weekRegularityPercent: regularityPercent,
      averagePainTrend: painTrend,
    };
  }

  /**
   * Exécute une callback avec un RequestContext "système" (bypass tenant)
   * pour les opérations cron, car il n'y a pas de requête HTTP active.
   */
  private async runAsSystem(
    patientId: string | Types.ObjectId,
    callback: () => Promise<void>,
  ): Promise<void> {
    return runWithRequestContext(
      {
        userId: String(patientId),
        bypassTenant: true,
        ipAddress: 'cron',
        userAgent: 'coach-cron',
      },
      callback,
    );
  }
}
