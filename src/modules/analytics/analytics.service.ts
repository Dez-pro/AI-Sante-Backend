import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import { DoctorProfile, DoctorProfileDocument } from '@modules/doctors/schemas/doctor-profile.schema';
import {
  Appointment,
  AppointmentDocument,
  AppointmentStatus,
} from '@modules/appointments/schemas/appointment.schema';
import {
  ConsentStatus,
  DataSharingConsent,
  DataSharingConsentDocument,
} from '@modules/consents/schemas/data-sharing-consent.schema';
import {
  PatientDisease,
  PatientDiseaseDocument,
} from '@modules/patient-diseases/schemas/patient-disease.schema';
import {
  DoctorVerdictStatus,
  RehabSession,
  RehabSessionDocument,
  RehabSessionStatus,
  ReviewPriority,
} from '@modules/rehab/schemas/rehab-session.schema';
import {
  MedicationLog,
  MedicationLogDocument,
  MedicationLogStatus,
} from '@modules/treatments/schemas/medication-log.schema';
import {
  Organization,
  OrganizationDocument,
} from '@modules/organizations/schemas/organization.schema';
import { User, UserDocument } from '@modules/users/schemas/user.schema';

export type AnalyticsPeriod = 'week' | 'month' | 'quarter' | 'year';

export interface PeriodRange {
  current: { from: Date; to: Date };
  previous: { from: Date; to: Date };
}

export interface PatientAnalytics {
  period: AnalyticsPeriod;
  regularityScore: number;
  completedSessions: number;
  abandonedSessions: number;
  totalRehabHours: number;
  averagePainTrend: 'improving' | 'stable' | 'worsening' | 'unknown';
  averageFatigueTrend: 'improving' | 'stable' | 'worsening' | 'unknown';
  medicationCompliance: number;
  vrSessionsCount: number;
  currentStreakDays: number;
  longestStreakDays: number;
  progressByDisease: Array<{
    diseaseId: Types.ObjectId;
    sessions: number;
    regularity: number;
    trend: 'improving' | 'stable' | 'worsening' | 'unknown';
  }>;
}

export interface DoctorAnalytics {
  period: AnalyticsPeriod;
  totalConsentingPatients: number;
  activePatients: number;
  upcomingAppointments: number;
  pendingReviews: number;
  urgentReviews: number;
  cohortRegularity: number;
  verdictsBreakdown: {
    correct: number;
    to_improve: number;
    incorrect: number;
  };
}

export interface OrgAnalytics {
  period: AnalyticsPeriod;
  totalMembers: number;
  activeDoctors: number;
  totalPatients: number;
  activePatients: number;
  sessionsCount: number;
  sessionsTrendPercent: number;
  topDiseases: Array<{
    diseaseId: Types.ObjectId;
    patientCount: number;
  }>;
  upcomingAppointments: number;
}

export interface PlatformAnalytics {
  totalUsers: number;
  usersByRole: Record<string, number>;
  doctorsByStatus: Record<string, number>;
  totalOrganizations: number;
  orgsByType: Record<string, number>;
  totalSessions: number;
  totalVrSessions: number;
  sessionsThisMonth: number;
  signupsThisMonth: number;
  totalAppointments: number;
  totalNarrativesGenerated: number;
}

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectModel(RehabSession.name)
    private readonly sessionModel: Model<RehabSessionDocument>,
    @InjectModel(MedicationLog.name)
    private readonly medLogModel: Model<MedicationLogDocument>,
    @InjectModel(PatientDisease.name)
    private readonly patientDiseaseModel: Model<PatientDiseaseDocument>,
    @InjectModel(Appointment.name)
    private readonly apptModel: Model<AppointmentDocument>,
    @InjectModel(DataSharingConsent.name)
    private readonly consentModel: Model<DataSharingConsentDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
    @InjectModel(DoctorProfile.name)
    private readonly doctorProfileModel: Model<DoctorProfileDocument>,
  ) {}

  // ─── Helpers ────────────────────────────────────────────
  private getPeriodRange(period: AnalyticsPeriod): PeriodRange {
    const now = new Date();
    const days =
      period === 'week' ? 7 : period === 'month' ? 30 : period === 'quarter' ? 90 : 365;
    const ms = days * 24 * 60 * 60 * 1000;
    return {
      current: { from: new Date(now.getTime() - ms), to: now },
      previous: { from: new Date(now.getTime() - 2 * ms), to: new Date(now.getTime() - ms) },
    };
  }

  private trendBetween(
    current: number | null,
    previous: number | null,
    delta = 0.5,
    invert = false,
  ): 'improving' | 'stable' | 'worsening' | 'unknown' {
    if (current === null || previous === null) return 'unknown';
    const diff = current - previous;
    if (Math.abs(diff) < delta) return 'stable';
    if (invert) {
      // Pour douleur/fatigue : valeur en baisse = amélioration
      return diff < 0 ? 'improving' : 'worsening';
    }
    return diff > 0 ? 'improving' : 'worsening';
  }

  private async avgFieldInRange(
    patientId: string | Types.ObjectId,
    field: 'painLevel' | 'fatigueLevel',
    range: { from: Date; to: Date },
  ): Promise<number | null> {
    const docs = await this.sessionModel
      .find({
        patientId,
        status: RehabSessionStatus.COMPLETED,
        completedAt: { $gte: range.from, $lt: range.to },
      })
      .select(field)
      .lean();
    const vals = docs
      .map((d) => (d as any)[field])
      .filter((v): v is number => typeof v === 'number');
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  // ─── PATIENT ────────────────────────────────────────────
  async patientAnalytics(
    patientId: string | Types.ObjectId,
    period: AnalyticsPeriod = 'month',
  ): Promise<PatientAnalytics> {
    const range = this.getPeriodRange(period);

    // Sessions sur la période courante
    const currentSessions = await this.sessionModel
      .find({
        patientId,
        startedAt: { $gte: range.current.from, $lt: range.current.to },
      })
      .select('status durationSeconds painLevel fatigueLevel vrData diseaseId')
      .lean();

    const completed = currentSessions.filter(
      (s) => s.status === RehabSessionStatus.COMPLETED,
    );
    const abandoned = currentSessions.filter(
      (s) => s.status === RehabSessionStatus.ABANDONED,
    );

    const regularityScore =
      currentSessions.length === 0
        ? 0
        : Math.round((completed.length / currentSessions.length) * 100);

    const totalRehabHours =
      Math.round(
        (completed.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0) /
          3600) *
          10,
      ) / 10;

    // Tendances douleur/fatigue : on compare moyenne courante vs précédente
    const currentPain = await this.avgFieldInRange(patientId, 'painLevel', range.current);
    const previousPain = await this.avgFieldInRange(patientId, 'painLevel', range.previous);
    const currentFatigue = await this.avgFieldInRange(patientId, 'fatigueLevel', range.current);
    const previousFatigue = await this.avgFieldInRange(patientId, 'fatigueLevel', range.previous);

    // Compliance médicaments
    const medLogs = await this.medLogModel
      .find({
        patientId,
        takenAt: { $gte: range.current.from, $lt: range.current.to },
      })
      .select('status')
      .lean();
    const taken = medLogs.filter((m) => m.status === MedicationLogStatus.TAKEN).length;
    const totalLogs = medLogs.length;
    const medicationCompliance =
      totalLogs === 0 ? 0 : Math.round((taken / totalLogs) * 100);

    const vrSessionsCount = completed.filter((s) => s.vrData != null).length;

    // Streaks
    const { current: currentStreak, longest: longestStreak } =
      await this.computeStreaks(patientId);

    // Progress par maladie
    const sessionsByDisease = new Map<string, typeof currentSessions>();
    for (const s of currentSessions) {
      const k = String(s.diseaseId);
      sessionsByDisease.set(k, [...(sessionsByDisease.get(k) ?? []), s]);
    }
    const progressByDisease = await Promise.all(
      Array.from(sessionsByDisease.entries()).map(async ([k, list]) => {
        const completedList = list.filter(
          (s) => s.status === RehabSessionStatus.COMPLETED,
        );
        const regularity =
          list.length === 0 ? 0 : Math.round((completedList.length / list.length) * 100);

        // Tendance par maladie : compare la régularité actuelle à la précédente
        const prevList = await this.sessionModel.countDocuments({
          patientId,
          diseaseId: new Types.ObjectId(k),
          startedAt: { $gte: range.previous.from, $lt: range.previous.to },
        });
        const prevCompleted = await this.sessionModel.countDocuments({
          patientId,
          diseaseId: new Types.ObjectId(k),
          status: RehabSessionStatus.COMPLETED,
          completedAt: { $gte: range.previous.from, $lt: range.previous.to },
        });
        const prevRegularity =
          prevList === 0 ? 0 : Math.round((prevCompleted / prevList) * 100);
        const trend =
          prevList === 0
            ? 'unknown'
            : this.trendBetween(regularity, prevRegularity, 5);

        return {
          diseaseId: new Types.ObjectId(k),
          sessions: completedList.length,
          regularity,
          trend,
        };
      }),
    );

    return {
      period,
      regularityScore,
      completedSessions: completed.length,
      abandonedSessions: abandoned.length,
      totalRehabHours,
      averagePainTrend: this.trendBetween(currentPain, previousPain, 0.5, true),
      averageFatigueTrend: this.trendBetween(currentFatigue, previousFatigue, 0.5, true),
      medicationCompliance,
      vrSessionsCount,
      currentStreakDays: currentStreak,
      longestStreakDays: longestStreak,
      progressByDisease,
    };
  }

  private async computeStreaks(
    patientId: string | Types.ObjectId,
  ): Promise<{ current: number; longest: number }> {
    const sessions = await this.sessionModel
      .find({ patientId, status: RehabSessionStatus.COMPLETED })
      .sort({ startedAt: -1 })
      .limit(365)
      .select('startedAt')
      .lean();
    if (sessions.length === 0) return { current: 0, longest: 0 };

    const days = new Set<string>();
    for (const s of sessions) {
      const d = new Date(s.startedAt);
      d.setUTCHours(0, 0, 0, 0);
      days.add(d.toISOString().slice(0, 10));
    }
    const sortedDays = Array.from(days).sort();
    let longest = 0;
    let current = 0;
    let prev: Date | null = null;
    for (const dayStr of sortedDays) {
      const d = new Date(dayStr);
      if (
        prev &&
        d.getTime() - prev.getTime() === 24 * 60 * 60 * 1000
      ) {
        current++;
      } else {
        current = 1;
      }
      longest = Math.max(longest, current);
      prev = d;
    }
    // Streak courant : depuis la fin
    let currentNow = 0;
    let cursor = new Date();
    cursor.setUTCHours(0, 0, 0, 0);
    while (days.has(cursor.toISOString().slice(0, 10))) {
      currentNow++;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    // Tolérance : si pas aujourd'hui mais hier, on accepte
    if (currentNow === 0) {
      const y = new Date();
      y.setUTCHours(0, 0, 0, 0);
      y.setUTCDate(y.getUTCDate() - 1);
      if (days.has(y.toISOString().slice(0, 10))) {
        cursor = y;
        while (days.has(cursor.toISOString().slice(0, 10))) {
          currentNow++;
          cursor.setUTCDate(cursor.getUTCDate() - 1);
        }
      }
    }

    return { current: currentNow, longest };
  }

  // ─── DOCTOR ─────────────────────────────────────────────
  async doctorAnalytics(
    doctorId: string | Types.ObjectId,
    period: AnalyticsPeriod = 'month',
  ): Promise<DoctorAnalytics> {
    const range = this.getPeriodRange(period);

    const consentingPatients = await this.consentModel
      .find({ doctorId, status: ConsentStatus.GRANTED })
      .select('patientId')
      .lean();
    const consentingPatientIds = consentingPatients.map(
      (c) => c.patientId as Types.ObjectId,
    );

    // Patients actifs : au moins une session sur la période, parmi les consentants
    const activePatientIds = (await this.sessionModel
      .distinct(
        'patientId',
        {
          patientId: { $in: consentingPatientIds },
          status: RehabSessionStatus.COMPLETED,
          completedAt: { $gte: range.current.from },
        } as any,
        { bypassTenant: true } as any,
      )) as Types.ObjectId[];

    const upcomingAppointments = await this.apptModel.countDocuments(
      {
        doctorId,
        status: AppointmentStatus.CONFIRMED,
        scheduledAt: { $gte: new Date() },
      },
      { bypassTenant: true } as any,
    );

    const pendingReviews = await this.sessionModel.countDocuments(
      {
        submittedToDoctorId: doctorId,
        submittedToDoctor: true,
        $or: [{ doctorVerdict: null }, { doctorVerdict: { $exists: false } }],
      },
      { bypassTenant: true } as any,
    );

    const urgentReviews = await this.sessionModel.countDocuments(
      {
        submittedToDoctorId: doctorId,
        submittedToDoctor: true,
        reviewPriority: ReviewPriority.URGENT,
        $or: [{ doctorVerdict: null }, { doctorVerdict: { $exists: false } }],
      },
      { bypassTenant: true } as any,
    );

    // Régularité moyenne de la cohorte (moyenne des régularités des patients consentants)
    let cohortRegularity = 0;
    if (consentingPatientIds.length > 0) {
      const regs = await Promise.all(
        consentingPatientIds.map(async (pid) => {
          const total = await this.sessionModel.countDocuments(
            {
              patientId: pid,
              startedAt: { $gte: range.current.from },
            },
            { bypassTenant: true } as any,
          );
          if (total === 0) return null;
          const done = await this.sessionModel.countDocuments(
            {
              patientId: pid,
              status: RehabSessionStatus.COMPLETED,
              startedAt: { $gte: range.current.from },
            },
            { bypassTenant: true } as any,
          );
          return Math.round((done / total) * 100);
        }),
      );
      const valid = regs.filter((v): v is number => v !== null);
      cohortRegularity =
        valid.length === 0
          ? 0
          : Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
    }

    // Verdicts donnés ce mois
    const verdicts = await this.sessionModel
      .find(
        {
          'doctorVerdict.verdictBy': new Types.ObjectId(String(doctorId)),
          'doctorVerdict.verdictAt': { $gte: range.current.from },
        },
        null,
        { bypassTenant: true },
      )
      .select('doctorVerdict.status')
      .lean();
    const verdictsBreakdown = {
      correct: verdicts.filter((v) => v.doctorVerdict?.status === DoctorVerdictStatus.CORRECT).length,
      to_improve: verdicts.filter((v) => v.doctorVerdict?.status === DoctorVerdictStatus.TO_IMPROVE).length,
      incorrect: verdicts.filter((v) => v.doctorVerdict?.status === DoctorVerdictStatus.INCORRECT).length,
    };

    return {
      period,
      totalConsentingPatients: consentingPatientIds.length,
      activePatients: activePatientIds.length,
      upcomingAppointments,
      pendingReviews,
      urgentReviews,
      cohortRegularity,
      verdictsBreakdown,
    };
  }

  // ─── ORGANIZATION ──────────────────────────────────────
  async orgAnalytics(
    organizationId: string | Types.ObjectId,
    period: AnalyticsPeriod = 'month',
  ): Promise<OrgAnalytics> {
    const range = this.getPeriodRange(period);

    const members = await this.userModel
      .find({ organizationId, deletedAt: null })
      .select('role')
      .lean();
    const activeDoctorsCount = members.filter(
      (m) => m.role === UserRole.MEDECIN,
    ).length;
    const totalPatients = members.filter((m) => m.role === UserRole.PATIENT).length;

    // Patients actifs (au moins une session ce mois)
    const patientIds = members
      .filter((m) => m.role === UserRole.PATIENT)
      .map((m) => m._id);
    const activePatientIds = (await this.sessionModel
      .distinct('patientId', {
        patientId: { $in: patientIds },
        status: RehabSessionStatus.COMPLETED,
        completedAt: { $gte: range.current.from },
      })) as Types.ObjectId[];

    // Sessions courantes + précédentes (pour la tendance)
    const sessionsCurrent = await this.sessionModel.countDocuments(
      {
        organizationId,
        status: RehabSessionStatus.COMPLETED,
        completedAt: { $gte: range.current.from, $lt: range.current.to },
      },
      { bypassTenant: true } as any,
    );
    const sessionsPrevious = await this.sessionModel.countDocuments(
      {
        organizationId,
        status: RehabSessionStatus.COMPLETED,
        completedAt: { $gte: range.previous.from, $lt: range.previous.to },
      },
      { bypassTenant: true } as any,
    );
    const sessionsTrendPercent =
      sessionsPrevious === 0
        ? sessionsCurrent === 0
          ? 0
          : 100
        : Math.round(((sessionsCurrent - sessionsPrevious) / sessionsPrevious) * 100);

    // Top maladies
    const topDiseasesAgg = await this.patientDiseaseModel.aggregate(
      [
        { $match: { patientId: { $in: patientIds }, status: 'active' } },
        { $group: { _id: '$diseaseId', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ],
      { bypassTenant: true } as any,
    );
    const topDiseases = topDiseasesAgg.map((d: any) => ({
      diseaseId: d._id,
      patientCount: d.count,
    }));

    const upcomingAppointments = await this.apptModel.countDocuments(
      {
        organizationId,
        status: AppointmentStatus.CONFIRMED,
        scheduledAt: { $gte: new Date() },
      },
      { bypassTenant: true } as any,
    );

    return {
      period,
      totalMembers: members.length,
      activeDoctors: activeDoctorsCount,
      totalPatients,
      activePatients: activePatientIds.length,
      sessionsCount: sessionsCurrent,
      sessionsTrendPercent,
      topDiseases,
      upcomingAppointments,
    };
  }

  // ─── PLATFORM (super_admin) ────────────────────────────
  async platformAnalytics(): Promise<PlatformAnalytics> {
    const [
      totalUsers,
      byRole,
      doctorsByStatusAgg,
      totalOrganizations,
      orgsByTypeAgg,
      totalSessions,
      totalVrSessions,
      sessionsThisMonth,
      signupsThisMonth,
      totalAppointments,
      totalNarratives,
    ] = await Promise.all([
      this.userModel.countDocuments({ deletedAt: null }),
      this.userModel.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ]),
      this.doctorProfileModel.aggregate([
        { $group: { _id: '$doctorStatus', count: { $sum: 1 } } },
      ]),
      this.orgModel.countDocuments({ isActive: true }),
      this.orgModel.aggregate([
        { $match: { isActive: true } },
        { $group: { _id: '$type', count: { $sum: 1 } } },
      ]),
      this.sessionModel.countDocuments({}, { bypassTenant: true } as any),
      this.sessionModel.countDocuments(
        { vrData: { $ne: null } },
        { bypassTenant: true } as any,
      ),
      this.sessionModel.countDocuments(
        {
          status: RehabSessionStatus.COMPLETED,
          completedAt: { $gte: this.getMonthStart() },
        },
        { bypassTenant: true } as any,
      ),
      this.userModel.countDocuments({ createdAt: { $gte: this.getMonthStart() } }),
      this.apptModel.countDocuments({}, { bypassTenant: true } as any),
      // Approximation : on compte les médicaments avec narrativeFr non null
      this.userModel.db.collection('medications').countDocuments({
        narrativeFr: { $ne: null },
      }),
    ]);

    const usersByRole: Record<string, number> = {};
    for (const r of byRole as any[]) usersByRole[r._id] = r.count;

    const doctorsByStatus: Record<string, number> = {
      [DoctorStatus.INCOMPLETE_PROFILE]: 0,
      [DoctorStatus.PENDING]: 0,
      [DoctorStatus.VERIFIED]: 0,
      [DoctorStatus.REJECTED]: 0,
      [DoctorStatus.SUSPENDED]: 0,
    };
    for (const r of doctorsByStatusAgg as any[]) {
      doctorsByStatus[r._id] = r.count;
    }

    const orgsByType: Record<string, number> = {};
    for (const r of orgsByTypeAgg as any[]) orgsByType[r._id] = r.count;

    return {
      totalUsers,
      usersByRole,
      doctorsByStatus,
      totalOrganizations,
      orgsByType,
      totalSessions,
      totalVrSessions,
      sessionsThisMonth,
      signupsThisMonth,
      totalAppointments,
      totalNarrativesGenerated: totalNarratives,
    };
  }

  private getMonthStart(): Date {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
    return d;
  }
}
