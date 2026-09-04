import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Organization,
  OrganizationDocument,
} from '@modules/organizations/schemas/organization.schema';
import { Plan, PlanCode, PlanDocument } from './schemas/plan.schema';

export type PlanFeatureKey =
  | 'messaging'
  | 'vrAccess'
  | 'coachAI'
  | 'medicalNarrative'
  | 'advancedAnalytics'
  | 'videoSubmissions'
  | 'acceptPatients'
  | 'multipleUsers';

export type PlanLimitKey =
  | 'maxRehabSessionsPerMonth'
  | 'maxAppointmentsPerMonth'
  | 'maxNarrativesPerMonth'
  | 'maxMessagesPerMonth'
  | 'maxPatientsPerDoctor'
  | 'maxDoctorsPerOrg'
  | 'historyDays';

@Injectable()
export class PlansService {
  private readonly logger = new Logger(PlansService.name);

  /** Cache simple en mémoire (les plans changent rarement). TTL 5 min. */
  private cache: { plans: PlanDocument[]; expiresAt: number } | null = null;
  private orgPlanCache = new Map<string, { plan: PlanDocument; expiresAt: number }>();

  constructor(
    @InjectModel(Plan.name)
    private readonly planModel: Model<PlanDocument>,
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
    private readonly config: ConfigService,
  ) {}

  /**
   * Kill-switch global : si false, toutes les limites/restrictions de plan
   * sont court-circuitées. La plateforme est entièrement accessible.
   *
   * V1 = false (mission d'accessibilité + démo investisseurs).
   * Sera activé en V2 quand l'intégration paiement sera prête.
   */
  isEnforcementEnabled(): boolean {
    return this.config.get<boolean>('payments.enforcementEnabled') === true;
  }

  // ─── Catalogue public ─────────────────────────────────────
  async listActive(): Promise<PlanDocument[]> {
    if (this.cache && Date.now() < this.cache.expiresAt) {
      return this.cache.plans;
    }
    const plans = await this.planModel
      .find({ isActive: true })
      .sort({ audience: 1, displayOrder: 1 })
      .exec();
    this.cache = { plans, expiresAt: Date.now() + 5 * 60 * 1000 };
    return plans;
  }

  async findByCode(code: string): Promise<PlanDocument | null> {
    return this.planModel.findOne({ code }).exec();
  }

  // ─── Récupération du plan d'une organisation ──────────────
  async getOrgPlan(orgId: string | Types.ObjectId): Promise<PlanDocument> {
    const key = String(orgId);
    const cached = this.orgPlanCache.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.plan;

    const org = await this.orgModel.findById(orgId).select('plan').lean();
    if (!org) {
      throw new NotFoundException({
        code: 'organization_not_found',
        message: 'Organisation introuvable.',
      });
    }
    const planCode = (org.plan as string) ?? PlanCode.FREE;
    const plan =
      (await this.findByCode(planCode)) ??
      (await this.findByCode(PlanCode.FREE));
    if (!plan) {
      throw new NotFoundException({
        code: 'plan_not_found',
        message:
          'Aucun plan trouvé en base. Avez-vous lancé `pnpm seed:plans` ?',
      });
    }
    this.orgPlanCache.set(key, {
      plan,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return plan;
  }

  invalidateOrgCache(orgId: string | Types.ObjectId) {
    this.orgPlanCache.delete(String(orgId));
  }

  // ─── Enforcement ─────────────────────────────────────────
  async canAccess(
    orgId: string | Types.ObjectId,
    feature: PlanFeatureKey,
  ): Promise<boolean> {
    // V1 kill-switch : tout est accessible
    if (!this.isEnforcementEnabled()) return true;

    const plan = await this.getOrgPlan(orgId);
    return Boolean(plan.features?.[feature]);
  }

  async getLimit(
    orgId: string | Types.ObjectId,
    limit: PlanLimitKey,
  ): Promise<number> {
    // V1 kill-switch : pas de limite
    if (!this.isEnforcementEnabled()) return -1;

    const plan = await this.getOrgPlan(orgId);
    const v = plan.limits?.[limit];
    return typeof v === 'number' ? v : -1;
  }

  /**
   * Helper : vérifie si un compteur est dans les limites.
   * Retourne `true` si limit=-1 (illimité) ou si currentCount < limit.
   * En V1, retourne toujours `ok: true` (kill-switch).
   */
  async isWithinLimit(
    orgId: string | Types.ObjectId,
    limit: PlanLimitKey,
    currentCount: number,
  ): Promise<{ ok: boolean; limit: number; current: number }> {
    // V1 kill-switch : pas de limite
    if (!this.isEnforcementEnabled()) {
      return { ok: true, limit: -1, current: currentCount };
    }

    const limitValue = await this.getLimit(orgId, limit);
    if (limitValue === -1) return { ok: true, limit: -1, current: currentCount };
    return {
      ok: currentCount < limitValue,
      limit: limitValue,
      current: currentCount,
    };
  }
}
