import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AuditService } from '@modules/audit/audit.service';
import { ConsentsService } from '@modules/consents/consents.service';
import { NotificationsService } from '@modules/notifications/notifications.service';
import { CoachService } from '@modules/coach/coach.service';
import { PlansService } from '@modules/plans/plans.service';
import { getRequestContext } from '@common/context/request-context';
import {
  NotificationChannel,
  NotificationSeverity,
} from '@modules/notifications/schemas/notification.schema';
import { UsersService } from '@modules/users/users.service';
import {
  CompleteSessionDto,
  DoctorVerdictDto,
  RetrySessionDto,
  StartSessionDto,
  SubmitToDoctorDto,
} from '../dto/rehab.dto';
import { Exercise, ExerciseDocument } from '../schemas/exercise.schema';
import {
  RehabProgram,
  RehabProgramDocument,
  RehabProgramType,
} from '../schemas/rehab-program.schema';
import {
  DoctorVerdictStatus,
  RehabSession,
  RehabSessionDocument,
  RehabSessionStatus,
  ReviewPriority,
  SafetyDecision,
  SatisfactionLevel,
  SubmissionReason,
} from '../schemas/rehab-session.schema';
import { SafetyGateService } from './safety-gate.service';

const MAX_RETRIES_PER_EXERCISE_PER_DAY = 3;
const HIGH_PAIN_THRESHOLD = 8;
const RECURRING_ABANDON_WINDOW_HOURS = 24;
const RECURRING_ABANDON_THRESHOLD = 2;

@Injectable()
export class RehabService {
  private readonly logger = new Logger(RehabService.name);

  constructor(
    @InjectModel(Exercise.name)
    private readonly exerciseModel: Model<ExerciseDocument>,
    @InjectModel(RehabProgram.name)
    private readonly programModel: Model<RehabProgramDocument>,
    @InjectModel(RehabSession.name)
    private readonly sessionModel: Model<RehabSessionDocument>,
    private readonly safetyGate: SafetyGateService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly coach: CoachService,
    private readonly consents: ConsentsService,
    private readonly plans: PlansService,
  ) {}

  // ─── Catalogue exercices ───────────────────────────────────
  async listExercises(query: {
    diseaseId?: string;
    category?: string;
    level?: string;
    vrOnly?: boolean;
    limit?: number;
  } = {}) {
    const filter: FilterQuery<ExerciseDocument> = { isActive: true };
    if (query.diseaseId) filter.relatedDiseaseIds = new Types.ObjectId(query.diseaseId);
    if (query.category) filter.category = query.category;
    if (query.level) filter.level = query.level;
    if (query.vrOnly) filter.isVrEnabled = true;

    // Plan enforcement : si l'org n'a pas vrAccess, on EXCLUT les exercices VR
    const ctx = getRequestContext();
    if (ctx?.organizationId) {
      const hasVr = await this.plans.canAccess(ctx.organizationId, 'vrAccess');
      if (!hasVr) {
        if (query.vrOnly) {
          // Demande explicite VR sans accès → réponse vide
          return [];
        }
        filter.isVrEnabled = { $ne: true } as any;
      }
    }

    return this.exerciseModel
      .find(filter)
      .limit(query.limit ?? 100)
      .sort({ level: 1, intensity: 1 })
      .exec();
  }

  async getExerciseById(id: string): Promise<ExerciseDocument> {
    const ex = await this.exerciseModel.findById(id).exec();
    if (!ex) {
      throw new NotFoundException({
        code: 'exercise_not_found',
        message: 'Exercice introuvable.',
      });
    }
    return ex;
  }

  // ─── Programmes ────────────────────────────────────────────
  async listPrograms(diseaseId?: string, patientId?: string | Types.ObjectId) {
    const filter: FilterQuery<RehabProgramDocument> = {
      isActive: true,
      $or: [
        { type: RehabProgramType.STANDARD },
        ...(patientId
          ? [{ type: RehabProgramType.CUSTOM, assignedToPatientId: new Types.ObjectId(String(patientId)) }]
          : []),
      ],
    };
    if (diseaseId) filter.diseaseId = new Types.ObjectId(diseaseId);
    return this.programModel
      .find(filter, null, { bypassTenant: true })
      .sort({ type: 1, level: 1 })
      .exec();
  }

  async getProgramById(id: string, patientId: string | Types.ObjectId) {
    const p = await this.programModel
      .findOne(
        {
          _id: id,
          $or: [
            { type: RehabProgramType.STANDARD },
            {
              type: RehabProgramType.CUSTOM,
              assignedToPatientId: new Types.ObjectId(String(patientId)),
            },
          ],
        },
        null,
        { bypassTenant: true },
      )
      .exec();
    if (!p) {
      throw new NotFoundException({
        code: 'program_not_found',
        message: 'Programme introuvable.',
      });
    }
    return p;
  }

  async getProgramProgress(programId: string, patientId: string | Types.ObjectId) {
    const program = await this.getProgramById(programId, patientId);
    const stages = program.stages ?? [];
    const allExerciseIds = stages.flatMap((s) => s.exerciseIds);
    const completedSessions = await this.sessionModel
      .find({
        patientId,
        exerciseId: { $in: allExerciseIds },
        status: RehabSessionStatus.COMPLETED,
        programId: program._id,
      })
      .select('exerciseId stageId')
      .lean()
      .exec();

    let previousStageUnlocked = true;
    const stagesProgress = stages
      .sort((a, b) => a.order - b.order)
      .map((stage) => {
        const sessionsForStage = completedSessions.filter(
          (s) => String(s.stageId) === String(stage._id),
        );
        const perExerciseCount = new Map<string, number>();
        for (const s of sessionsForStage) {
          const k = String(s.exerciseId);
          perExerciseCount.set(k, (perExerciseCount.get(k) ?? 0) + 1);
        }
        const totalNeeded = stage.exerciseIds.length * stage.requiredCompletions;
        const totalCompleted = Array.from(perExerciseCount.entries()).reduce(
          (sum, [_id, count]) => sum + Math.min(count, stage.requiredCompletions),
          0,
        );
        const percentage =
          totalNeeded === 0 ? 0 : Math.round((totalCompleted / totalNeeded) * 100);
        const isComplete = percentage >= stage.completionThreshold;
        const isUnlocked = previousStageUnlocked;
        previousStageUnlocked = isComplete;
        return {
          stageId: stage._id,
          order: stage.order,
          title: stage.title,
          description: stage.description,
          isUnlocked,
          isComplete,
          percentage,
          totalCompleted,
          totalNeeded,
          exercises: stage.exerciseIds.map((exId) => ({
            exerciseId: exId,
            completed: perExerciseCount.get(String(exId)) ?? 0,
            required: stage.requiredCompletions,
          })),
        };
      });

    return {
      programId: program._id,
      name: program.name,
      stages: stagesProgress,
    };
  }

  // ─── Safety check ─────────────────────────────────────────
  async safetyCheck(patientId: string | Types.ObjectId, exerciseId: string) {
    const exercise = await this.getExerciseById(exerciseId);
    const result = await this.safetyGate.evaluate({ patientId, exercise });
    if (result.decision === SafetyDecision.BLOCK) {
      const alternatives = await this.exerciseModel
        .find({
          isActive: true,
          category: exercise.category,
          _id: { $ne: exercise._id },
          isVrEnabled: false,
          safetyTags: { $not: { $in: ['high_impact', 'vertigo_risk', 'cardio_intense'] } },
        })
        .limit(3)
        .exec();
      result.alternativeExerciseIds = alternatives.map((a) => a._id as Types.ObjectId);
    }
    return result;
  }

  // ─── Démarrer une session (ou un retry) ──────────────────
  async startSession(
    patientId: string | Types.ObjectId,
    dto: StartSessionDto,
    options: { skipSafetyGate?: boolean; retryOf?: Types.ObjectId } = {},
  ) {
    const exercise = await this.getExerciseById(dto.exerciseId);

    // Plan enforcement : exercice VR nécessite feature vrAccess
    if (exercise.isVrEnabled) {
      const ctx = getRequestContext();
      if (ctx?.organizationId) {
        const hasVr = await this.plans.canAccess(ctx.organizationId, 'vrAccess');
        if (!hasVr) {
          throw new ForbiddenException({
            code: 'plan_feature_required',
            message:
              'Les exercices VR nécessitent un plan Premium. Mettez à niveau votre compte pour y accéder.',
            details: [{ code: 'feature_vr_access', field: 'plan' }],
          });
        }
      }
    }

    let safety;
    if (options.skipSafetyGate) {
      safety = {
        passed: true,
        decision: SafetyDecision.ALLOW,
        warnings: [],
        blockedReason: null,
        alternativeExerciseIds: [],
        evaluatedAt: new Date(),
      };
    } else {
      safety = await this.safetyGate.evaluate({ patientId, exercise });

      if (safety.decision === SafetyDecision.BLOCK) {
        const alternatives = await this.exerciseModel
          .find({ isActive: true, category: exercise.category, _id: { $ne: exercise._id } })
          .limit(3)
          .exec();
        safety.alternativeExerciseIds = alternatives.map((a) => a._id as Types.ObjectId);

        await this.sessionModel.create({
          patientId: new Types.ObjectId(String(patientId)),
          exerciseId: exercise._id,
          diseaseId: new Types.ObjectId(dto.diseaseId),
          programId: dto.programId ? new Types.ObjectId(dto.programId) : null,
          stageId: dto.stageId ? new Types.ObjectId(dto.stageId) : null,
          status: RehabSessionStatus.BLOCKED_BY_SAFETY,
          safetyGateResult: safety,
        });

        await this.audit.log({
          action: 'rehab.session.blocked',
          targetType: 'exercise',
          targetId: exercise._id as Types.ObjectId,
          payload: { reason: safety.blockedReason },
        });

        throw new HttpException({
          statusCode: 423,
          code: 'safety_gate_blocked',
          message:
            safety.blockedReason ??
            'Cet exercice est temporairement déconseillé selon votre profil.',
          details: safety.warnings.map((w) => ({ code: w.code, message: w.message })),
          alternativeExerciseIds: safety.alternativeExerciseIds,
        }, 423);
      }
    }

    const session = await this.sessionModel.create({
      patientId: new Types.ObjectId(String(patientId)),
      exerciseId: exercise._id,
      diseaseId: new Types.ObjectId(dto.diseaseId),
      programId: dto.programId ? new Types.ObjectId(dto.programId) : null,
      stageId: dto.stageId ? new Types.ObjectId(dto.stageId) : null,
      retryOf: options.retryOf ?? null,
      status: RehabSessionStatus.IN_PROGRESS,
      safetyGateResult: safety,
    });

    await this.audit.log({
      action: options.retryOf ? 'rehab.session.retry_start' : 'rehab.session.start',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { exerciseCode: exercise.code, decision: safety.decision },
    });

    return session;
  }

  // ─── Compléter une session ───────────────────────────────
  async completeSession(
    patientId: string | Types.ObjectId,
    sessionId: string,
    dto: CompleteSessionDto,
  ) {
    const session = await this.sessionModel.findOne({ _id: sessionId, patientId });
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found',
        message: 'Session introuvable.',
      });
    }
    if (session.status !== RehabSessionStatus.IN_PROGRESS) {
      throw new ConflictException({
        code: 'session_not_in_progress',
        message: 'Cette session n\'est pas en cours.',
      });
    }

    session.status = RehabSessionStatus.COMPLETED;
    session.completedAt = new Date();
    session.durationSeconds = dto.durationSeconds;
    if (dto.painLevel != null) session.painLevel = dto.painLevel;
    if (dto.fatigueLevel != null) session.fatigueLevel = dto.fatigueLevel;
    if (dto.satisfactionLevel != null) session.satisfactionLevel = dto.satisfactionLevel;
    if (dto.satisfaction) session.satisfaction = dto.satisfaction;
    if (dto.difficulty) session.difficulty = dto.difficulty;
    if (dto.gestureReproduction) session.gestureReproduction = dto.gestureReproduction;
    if (dto.patientComment) session.patientComment = dto.patientComment;
    if (dto.patientQuestion) session.patientQuestion = dto.patientQuestion;
    if (dto.vrData) {
      session.vrData = {
        device: dto.vrData.device,
        appVersion: dto.vrData.appVersion,
        immersiveMode: dto.vrData.immersiveMode ?? true,
        vrSessionDurationSeconds: dto.vrData.vrSessionDurationSeconds ?? 0,
        vrSelfScore: dto.vrData.vrSelfScore,
      } as any;
    }
    await session.save();

    await this.audit.log({
      action: 'rehab.session.complete',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: {
        duration: dto.durationSeconds,
        painLevel: dto.painLevel,
        fatigueLevel: dto.fatigueLevel,
        satisfaction: dto.satisfaction,
      },
    });

    // Auto-détection des cas urgents
    await this.maybeAutoSubmit(session);

    // Détection de transition d'étape / programme (si la session était dans un programme)
    const { stageJustCompleted, programJustCompleted, stageName, programName } =
      await this.detectStageTransition(session);

    // Déclencheurs Coach IA (non-bloquant, erreurs silencieuses dans le service)
    void this.coach.afterSessionCompleted(session.patientId, {
      painLevel: session.painLevel,
      programId: session.programId,
      stageId: session.stageId,
      stageJustCompleted,
      programJustCompleted,
      stageName,
      programName,
    });

    return session;
  }

  /**
   * Détecte si la session courante vient de débloquer une étape ou de terminer un programme.
   * Pour cela, on calcule la progression AVEC la session courante, et on regarde si une étape
   * passe à `isComplete=true` ET si le seuil n'était pas franchi avant cette session.
   */
  private async detectStageTransition(session: RehabSessionDocument): Promise<{
    stageJustCompleted: boolean;
    programJustCompleted: boolean;
    stageName?: string;
    programName?: string;
  }> {
    if (!session.programId || !session.stageId) {
      return { stageJustCompleted: false, programJustCompleted: false };
    }
    try {
      const program = await this.programModel
        .findById(session.programId, null, { bypassTenant: true })
        .exec();
      if (!program) return { stageJustCompleted: false, programJustCompleted: false };

      const stage = (program.stages ?? []).find(
        (s) => String(s._id) === String(session.stageId),
      );
      if (!stage) return { stageJustCompleted: false, programJustCompleted: false };

      // Recalcule la progression courante (inclut la session qu'on vient de save)
      const progress = await this.getProgramProgress(
        String(program._id),
        session.patientId,
      );
      const stageProgress = progress.stages.find(
        (sp) => String(sp.stageId) === String(stage._id),
      );
      if (!stageProgress || !stageProgress.isComplete) {
        return { stageJustCompleted: false, programJustCompleted: false };
      }

      // Pour confirmer la transition : on regarde si l'étape était DÉJÀ complète
      // AVANT cette session. Si oui, c'est une exécution de plus, pas un déblocage.
      // On compte les sessions complétées de cette étape, excluant celle-ci.
      const completedExcludingCurrent = await this.sessionModel.countDocuments({
        patientId: session.patientId,
        programId: program._id,
        stageId: stage._id,
        status: RehabSessionStatus.COMPLETED,
        _id: { $ne: session._id },
      });
      // Recalcule "isComplete avant cette session" : on simule la progression
      // en soustrayant 1 si la session courante comptait dans la complétion.
      // Approximation simple : si total complétions courantes - 1 < seuil → c'est la transition
      const totalNeeded = stage.exerciseIds.length * stage.requiredCompletions;
      const totalCompletedBefore = Math.max(0, completedExcludingCurrent);
      const percentageBefore =
        totalNeeded === 0
          ? 0
          : Math.round(
              (Math.min(totalCompletedBefore, totalNeeded) / totalNeeded) * 100,
            );
      const wasCompleteBefore = percentageBefore >= stage.completionThreshold;

      const stageJustCompleted = !wasCompleteBefore;

      // Programme terminé = toutes les étapes complètes
      const programJustCompleted =
        stageJustCompleted && progress.stages.every((s) => s.isComplete);

      return {
        stageJustCompleted,
        programJustCompleted,
        stageName: stage.title?.fr ?? stage.title?.en ?? undefined,
        programName: program.name?.fr ?? program.name?.en ?? undefined,
      };
    } catch (err) {
      this.logger.warn(
        `detectStageTransition failed: ${err instanceof Error ? err.message : err}`,
      );
      return { stageJustCompleted: false, programJustCompleted: false };
    }
  }

  async abandonSession(
    patientId: string | Types.ObjectId,
    sessionId: string,
    reason?: string,
  ) {
    const session = await this.sessionModel.findOne({ _id: sessionId, patientId });
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found',
        message: 'Session introuvable.',
      });
    }
    session.status = RehabSessionStatus.ABANDONED;
    session.completedAt = new Date();
    session.patientComment = reason ?? null;
    await session.save();

    await this.audit.log({
      action: 'rehab.session.abandon',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { reason },
    });

    await this.maybeAutoSubmitAbandon(session);
  }

  // ─── Retry (reprendre la session après insatisfaction) ───
  async retrySession(
    patientId: string | Types.ObjectId,
    sessionId: string,
    _dto: RetrySessionDto,
  ) {
    const session = await this.sessionModel.findOne({ _id: sessionId, patientId });
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found',
        message: 'Session introuvable.',
      });
    }
    if (session.status !== RehabSessionStatus.COMPLETED) {
      throw new ConflictException({
        code: 'session_not_completed',
        message: 'Seules les sessions complétées peuvent être reprises.',
      });
    }
    if (session.retriedBy) {
      throw new ConflictException({
        code: 'session_already_retried',
        message: 'Cette session a déjà été reprise.',
      });
    }

    // Limite : 3 retries / exercice / jour
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const retriesToday = await this.sessionModel.countDocuments({
      patientId,
      exerciseId: session.exerciseId,
      status: RehabSessionStatus.UNSATISFIED_RETRIED,
      updatedAt: { $gte: todayStart },
    });
    if (retriesToday >= MAX_RETRIES_PER_EXERCISE_PER_DAY) {
      throw new ConflictException({
        code: 'retry_limit_reached',
        message: `Vous avez déjà repris cet exercice ${MAX_RETRIES_PER_EXERCISE_PER_DAY} fois aujourd'hui. Reposez-vous et réessayez demain.`,
      });
    }

    // Marque l'ancienne session
    session.status = RehabSessionStatus.UNSATISFIED_RETRIED;
    session.satisfaction = SatisfactionLevel.UNSATISFIED;
    await session.save();

    // Lance une nouvelle session pour le même exercice
    const skipSafety = Date.now() - session.startedAt.getTime() < 30 * 60 * 1000;
    const newSession = await this.startSession(
      patientId,
      {
        exerciseId: String(session.exerciseId),
        diseaseId: String(session.diseaseId),
        programId: session.programId ? String(session.programId) : undefined,
        stageId: session.stageId ? String(session.stageId) : undefined,
      },
      { skipSafetyGate: skipSafety, retryOf: session._id as Types.ObjectId },
    );

    session.retriedBy = newSession._id as Types.ObjectId;
    await session.save();

    await this.audit.log({
      action: 'rehab.session.retry',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { newSessionId: newSession._id },
    });

    return newSession;
  }

  // ─── Soumission manuelle au médecin ──────────────────────
  async submitToDoctor(
    patientId: string | Types.ObjectId,
    sessionId: string,
    dto: SubmitToDoctorDto,
  ) {
    const session = await this.sessionModel.findOne({ _id: sessionId, patientId });
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found',
        message: 'Session introuvable.',
      });
    }
    if (session.submittedToDoctor) {
      throw new ConflictException({
        code: 'session_already_submitted',
        message: 'Cette session a déjà été soumise.',
      });
    }
    if (
      session.status !== RehabSessionStatus.COMPLETED &&
      session.status !== RehabSessionStatus.ABANDONED
    ) {
      throw new BadRequestException({
        code: 'session_not_finalized',
        message: 'Vous ne pouvez soumettre qu\'une session terminée ou abandonnée.',
      });
    }

    const doctorId = await this.users.getReferringDoctorId(patientId);
    if (!doctorId) {
      throw new BadRequestException({
        code: 'no_referring_doctor',
        message:
          'Vous n\'avez pas de médecin référent. Assignez-en un dans votre profil avant de soumettre.',
      });
    }

    // RGPD : vérifier consentement explicite pour le partage des sessions
    const consented = await this.consents.canDoctorSee(
      doctorId,
      patientId,
      'rehabSessions',
    );
    if (!consented) {
      throw new ForbiddenException({
        code: 'consent_required_rehab_sessions',
        message:
          'Vous devez activer le partage "Sessions de rééducation" avec votre médecin avant de soumettre.',
      });
    }

    if (dto.patientQuestion) session.patientQuestion = dto.patientQuestion;
    session.submittedToDoctor = true;
    session.submittedToDoctorAt = new Date();
    session.submittedToDoctorId = doctorId;
    session.submissionReason = SubmissionReason.MANUAL;
    session.reviewPriority = this.computePriority(session);
    await session.save();

    await this.notifyDoctorOfSubmission(session, doctorId);
    await this.audit.log({
      action: 'rehab.session.submit_to_doctor',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { doctorId, priority: session.reviewPriority, reason: 'manual' },
    });

    return session;
  }

  // ─── Auto-soumission après complétion (cas urgents) ──────
  private async maybeAutoSubmit(session: RehabSessionDocument): Promise<void> {
    if (session.submittedToDoctor) return;

    let reason: SubmissionReason | null = null;
    if (session.painLevel != null && session.painLevel >= HIGH_PAIN_THRESHOLD) {
      reason = SubmissionReason.AUTO_HIGH_PAIN;
    } else if (session.patientQuestion && session.patientQuestion.length > 0) {
      reason = SubmissionReason.AUTO_PATIENT_QUESTION;
    }
    if (!reason) return;

    const doctorId = await this.users.getReferringDoctorId(session.patientId);
    if (!doctorId) {
      this.logger.warn(
        `Auto-submit déclenché pour patientId=${session.patientId} mais pas de médecin référent.`,
      );
      session.reviewPriority = this.computePriority(session);
      await session.save();
      return;
    }

    // RGPD : skip silencieux si consent non accordé
    const consented = await this.consents.canDoctorSee(
      doctorId,
      session.patientId,
      'rehabSessions',
    );
    if (!consented) {
      this.logger.warn(
        `Auto-submit skipped for patientId=${session.patientId}: consent.rehabSessions=false.`,
      );
      session.reviewPriority = this.computePriority(session);
      await session.save();
      return;
    }

    session.submittedToDoctor = true;
    session.submittedToDoctorAt = new Date();
    session.submittedToDoctorId = doctorId;
    session.submissionReason = reason;
    session.reviewPriority = this.computePriority(session);
    await session.save();

    await this.notifyDoctorOfSubmission(session, doctorId);
    await this.audit.log({
      action: 'rehab.session.auto_submit',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { doctorId, reason, priority: session.reviewPriority },
    });
  }

  private async maybeAutoSubmitAbandon(session: RehabSessionDocument): Promise<void> {
    const since = new Date(Date.now() - RECURRING_ABANDON_WINDOW_HOURS * 60 * 60 * 1000);
    const recentAbandons = await this.sessionModel.countDocuments({
      patientId: session.patientId,
      exerciseId: session.exerciseId,
      status: RehabSessionStatus.ABANDONED,
      completedAt: { $gte: since },
    });
    if (recentAbandons < RECURRING_ABANDON_THRESHOLD) return;

    // Coach IA : message de soutien empathique
    void this.coach.afterAbandonRecurring(session.patientId, recentAbandons);

    const doctorId = await this.users.getReferringDoctorId(session.patientId);
    if (!doctorId) return;

    // RGPD : skip silencieux si consent non accordé
    const consented = await this.consents.canDoctorSee(
      doctorId,
      session.patientId,
      'rehabSessions',
    );
    if (!consented) {
      this.logger.warn(
        `Auto-submit (abandon) skipped for patientId=${session.patientId}: consent.rehabSessions=false.`,
      );
      return;
    }

    session.submittedToDoctor = true;
    session.submittedToDoctorAt = new Date();
    session.submittedToDoctorId = doctorId;
    session.submissionReason = SubmissionReason.AUTO_RECURRING_ABANDON;
    session.reviewPriority = ReviewPriority.URGENT;
    await session.save();

    await this.notifyDoctorOfSubmission(session, doctorId);
    await this.audit.log({
      action: 'rehab.session.auto_submit',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { doctorId, reason: 'recurring_abandon', count: recentAbandons },
    });
  }

  private computePriority(session: RehabSessionDocument): ReviewPriority {
    if (
      (session.painLevel != null && session.painLevel >= HIGH_PAIN_THRESHOLD) ||
      session.submissionReason === SubmissionReason.AUTO_RECURRING_ABANDON
    ) {
      return ReviewPriority.URGENT;
    }
    if (
      session.patientQuestion ||
      session.gestureReproduction === 'no' ||
      session.difficulty === 'hard'
    ) {
      return ReviewPriority.IMPORTANT;
    }
    return ReviewPriority.STANDARD;
  }

  private async notifyDoctorOfSubmission(
    session: RehabSessionDocument,
    doctorId: Types.ObjectId,
  ): Promise<void> {
    const isUrgent = session.reviewPriority === ReviewPriority.URGENT;
    await this.notifications.send({
      userId: doctorId,
      type: 'doctor.session.review_requested',
      severity: isUrgent ? NotificationSeverity.URGENT : NotificationSeverity.INFO,
      channels: isUrgent
        ? [
            NotificationChannel.IN_APP,
            NotificationChannel.SMS,
            NotificationChannel.PUSH,
            NotificationChannel.EMAIL,
          ]
        : [NotificationChannel.IN_APP],
      title: {
        fr: isUrgent
          ? 'Patient en alerte — Action requise'
          : 'Nouvelle session à examiner',
      },
      body: {
        fr: isUrgent
          ? 'Un de vos patients a signalé un événement nécessitant votre attention rapide.'
          : 'Un patient vous a soumis une session de rééducation pour relecture.',
      },
      data: {
        sessionId: String(session._id),
        patientId: String(session.patientId),
        priority: session.reviewPriority,
        submissionReason: session.submissionReason,
      },
    });
  }

  // ─── Côté médecin : boîte de réception + verdict ─────────
  async listPendingReviewsForDoctor(
    doctorId: string | Types.ObjectId,
    page = 1,
    limit = 20,
  ) {
    const filter: FilterQuery<RehabSessionDocument> = {
      submittedToDoctor: true,
      submittedToDoctorId: doctorId,
      $or: [{ doctorVerdict: null }, { doctorVerdict: { $exists: false } }],
    };
    const priorityOrder: Record<string, number> = {
      [ReviewPriority.URGENT]: 0,
      [ReviewPriority.IMPORTANT]: 1,
      [ReviewPriority.STANDARD]: 2,
    };
    const [items, total] = await Promise.all([
      this.sessionModel
        .find(filter, null, { bypassTenant: true })
        .populate('patientId', 'firstName lastName')
        .populate('exerciseId', 'code title category')
        .populate('diseaseId', 'code patientLabel')
        .exec(),
      this.sessionModel.countDocuments(filter),
    ]);
    const sorted = items.sort((a, b) => {
      const pa = priorityOrder[a.reviewPriority ?? ReviewPriority.STANDARD];
      const pb = priorityOrder[b.reviewPriority ?? ReviewPriority.STANDARD];
      if (pa !== pb) return pa - pb;
      return (
        (a.submittedToDoctorAt?.getTime() ?? 0) -
        (b.submittedToDoctorAt?.getTime() ?? 0)
      );
    });
    const skip = (page - 1) * limit;
    return {
      items: sorted.slice(skip, skip + limit),
      total,
      page,
      limit,
    };
  }

  async getSubmittedSessionForDoctor(
    doctorId: string | Types.ObjectId,
    sessionId: string,
  ) {
    const session = await this.sessionModel
      .findOne(
        {
          _id: sessionId,
          submittedToDoctor: true,
          submittedToDoctorId: doctorId,
        },
        null,
        { bypassTenant: true },
      )
      .populate('patientId', 'firstName lastName phoneE164')
      .populate('exerciseId')
      .populate('diseaseId', 'code patientLabel category')
      .exec();
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found_or_not_assigned',
        message: 'Session introuvable ou non assignée à votre revue.',
      });
    }

    // RGPD : récupère le scope du consent et masque les champs non autorisés
    const scope = await this.consents.getScope(doctorId, session.patientId);
    return this.applyConsentScopeToSession(session.toObject(), scope);
  }

  /**
   * Masque les champs sensibles d'une session selon le scope de consentement.
   * Le médecin garde toujours les métadonnées de base (date, statut, priorité).
   */
  private applyConsentScopeToSession(session: any, scope: Record<string, boolean>) {
    const masked = { ...session };
    if (!scope.rehabSessions) {
      // Sans consent rehab : on garde uniquement les méta (pas de ressentis ni de comportement)
      masked.painLevel = null;
      masked.fatigueLevel = null;
      masked.satisfactionLevel = null;
      masked.satisfaction = null;
      masked.difficulty = null;
      masked.gestureReproduction = null;
      masked.patientComment = null;
      masked.patientQuestion = null;
      masked._maskedFields = (masked._maskedFields ?? []).concat([
        'painLevel', 'fatigueLevel', 'satisfactionLevel',
        'satisfaction', 'difficulty', 'gestureReproduction',
        'patientComment', 'patientQuestion',
      ]);
    }
    if (!scope.vrDetails) {
      masked.vrData = null;
      masked._maskedFields = (masked._maskedFields ?? []).concat(['vrData']);
    }
    // La vidéo est considérée comme du contenu "session" → couverte par rehabSessions
    if (!scope.rehabSessions && masked.video) {
      masked.video = { mimeType: masked.video.mimeType, hasVideo: true };
      masked._maskedFields = (masked._maskedFields ?? []).concat(['video.content']);
    }
    masked._consentScope = scope;
    return masked;
  }

  async getMaskedPendingReviewsForDoctor(
    doctorId: string | Types.ObjectId,
    page = 1,
    limit = 20,
  ) {
    const result = await this.listPendingReviewsForDoctor(doctorId, page, limit);
    const masked = await Promise.all(
      result.items.map(async (s) => {
        const scope = await this.consents.getScope(doctorId, s.patientId);
        return this.applyConsentScopeToSession(s.toObject(), scope);
      }),
    );
    return { ...result, items: masked };
  }

  async setVerdict(
    doctorId: string | Types.ObjectId,
    sessionId: string,
    dto: DoctorVerdictDto,
  ) {
    const session = await this.sessionModel.findOne(
      {
        _id: sessionId,
        submittedToDoctor: true,
        submittedToDoctorId: doctorId,
      },
      null,
      { bypassTenant: true },
    );
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found_or_not_assigned',
        message: 'Session introuvable ou non assignée à votre revue.',
      });
    }
    if (session.doctorVerdict) {
      throw new ConflictException({
        code: 'verdict_already_set',
        message: 'Un verdict a déjà été rendu sur cette session.',
      });
    }

    session.doctorVerdict = {
      verdictBy: new Types.ObjectId(String(doctorId)),
      verdictAt: new Date(),
      status: dto.status,
      comment: dto.comment ?? null,
      nextRecommendation: dto.nextRecommendation ?? null,
    } as any;
    await session.save();

    await this.audit.log({
      action: 'doctor.session.verdict',
      actorId: doctorId,
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { status: dto.status, comment: dto.comment },
    });

    await this.notifications.send({
      userId: session.patientId,
      type: 'patient.session.verdict_ready',
      severity:
        dto.status === DoctorVerdictStatus.INCORRECT
          ? NotificationSeverity.WARNING
          : NotificationSeverity.INFO,
      channels: [NotificationChannel.IN_APP],
      title: { fr: 'Votre médecin a examiné votre session' },
      body: {
        fr:
          dto.status === DoctorVerdictStatus.CORRECT
            ? 'Bonne nouvelle : votre médecin valide votre exécution.'
            : dto.status === DoctorVerdictStatus.TO_IMPROVE
              ? 'Votre médecin vous a laissé quelques conseils pour vous améliorer.'
              : 'Votre médecin vous propose des ajustements. Consultez son commentaire.',
      },
      data: {
        sessionId: String(session._id),
        verdictStatus: dto.status,
      },
    });

    // Coach IA : message d'encouragement après verdict positif
    if (dto.status === DoctorVerdictStatus.CORRECT) {
      void this.coach.afterPositiveVerdict(session.patientId);
    }

    return session;
  }

  // ─── Vidéo (métadonnées) ─────────────────────────────────
  async attachVideo(
    patientId: string | Types.ObjectId,
    sessionId: string,
    video: {
      storageKey: string;
      mimeType: string;
      sizeBytes: number;
      durationSeconds: number;
    },
  ) {
    const session = await this.sessionModel.findOne({ _id: sessionId, patientId });
    if (!session) {
      throw new NotFoundException({
        code: 'session_not_found',
        message: 'Session introuvable.',
      });
    }
    session.video = {
      ...video,
      uploadedAt: new Date(),
    } as any;
    await session.save();

    await this.audit.log({
      action: 'rehab.session.video_upload',
      targetType: 'rehabSession',
      targetId: session._id as Types.ObjectId,
      payload: { sizeBytes: video.sizeBytes, mimeType: video.mimeType },
    });

    return session;
  }

  async getSessionVideoKey(
    patientId: string | Types.ObjectId,
    sessionId: string,
  ): Promise<string | null> {
    const session = await this.sessionModel
      .findOne({ _id: sessionId, patientId })
      .select('video')
      .lean();
    return session?.video?.storageKey ?? null;
  }

  async getSubmittedVideoKeyForDoctor(
    doctorId: string | Types.ObjectId,
    sessionId: string,
  ): Promise<string | null> {
    const session = await this.sessionModel
      .findOne(
        {
          _id: sessionId,
          submittedToDoctor: true,
          submittedToDoctorId: doctorId,
        },
        null,
        { bypassTenant: true },
      )
      .select('video')
      .lean();
    return session?.video?.storageKey ?? null;
  }

  // ─── Historique patient ──────────────────────────────────
  async listSessions(
    patientId: string | Types.ObjectId,
    filters: { diseaseId?: string; from?: string; to?: string; status?: string } = {},
    page = 1,
    limit = 20,
  ) {
    const filter: FilterQuery<RehabSessionDocument> = { patientId };
    if (filters.diseaseId) filter.diseaseId = new Types.ObjectId(filters.diseaseId);
    if (filters.status) filter.status = filters.status as RehabSessionStatus;
    if (filters.from || filters.to) {
      filter.startedAt = {};
      if (filters.from) filter.startedAt.$gte = new Date(filters.from);
      if (filters.to) filter.startedAt.$lte = new Date(filters.to);
    }
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.sessionModel
        .find(filter)
        .sort({ startedAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('exerciseId', 'code title category isVrEnabled')
        .exec(),
      this.sessionModel.countDocuments(filter),
    ]);
    return { items, total, page, limit };
  }
}
