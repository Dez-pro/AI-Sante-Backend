import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { RequireDoctorStatus } from '@common/guards/doctor-status.guard';
import { DoctorStatus, OrganizationType, UserRole } from '@common/enums/role.enum';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Organization,
  OrganizationDocument,
} from '@modules/organizations/schemas/organization.schema';
import { AnalyticsPeriod, AnalyticsService } from './analytics.service';

const VALID_PERIODS: AnalyticsPeriod[] = ['week', 'month', 'quarter', 'year'];

@ApiTags('Analytics')
@ApiBearerAuth('bearerAuth')
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
  ) {}

  private parsePeriod(period?: string): AnalyticsPeriod {
    if (!period) return 'month';
    if (!VALID_PERIODS.includes(period as AnalyticsPeriod)) {
      throw new BadRequestException({
        code: 'invalid_period',
        message: `period doit être l'un de : ${VALID_PERIODS.join(', ')}`,
      });
    }
    return period as AnalyticsPeriod;
  }

  // ─── Patient ──────────────────────────────────────────
  @Get('patient')
  @Roles(UserRole.PATIENT)
  @ApiOperation({
    summary:
      'Mes KPI personnels (régularité, tendances, streaks, progression par maladie).',
  })
  patientKpis(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
  ) {
    return this.analytics.patientAnalytics(user.userId, this.parsePeriod(period));
  }

  // ─── Doctor ───────────────────────────────────────────
  @Get('doctor')
  @Roles(UserRole.MEDECIN)
  @RequireDoctorStatus(DoctorStatus.VERIFIED)
  @ApiOperation({
    summary:
      'KPI de mon activité (patients consentants, RDV, reviews en attente, verdicts).',
  })
  doctorKpis(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
  ) {
    return this.analytics.doctorAnalytics(user.userId, this.parsePeriod(period));
  }

  // ─── Organisation (admin de centre/ONG) ──────────────
  @Get('organization')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'KPI de mon organisation (membres, sessions, top maladies, RDV). Réservé aux admins de centre/ONG/hôpital.',
  })
  async orgKpis(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
  ) {
    // Refuse pour les organisations personal (pas de sens)
    const org = await this.orgModel.findById(user.organizationId).lean();
    if (!org) {
      throw new NotFoundException({
        code: 'organization_not_found',
        message: 'Organisation introuvable.',
      });
    }
    if (org.type === OrganizationType.PERSONAL) {
      throw new ForbiddenException({
        code: 'no_org_analytics_for_personal',
        message:
          "Les statistiques d'organisation ne sont disponibles que pour les centres, ONG ou hôpitaux.",
      });
    }
    return this.analytics.orgAnalytics(
      user.organizationId,
      this.parsePeriod(period),
    );
  }

  // ─── Plateforme (super_admin) ────────────────────────
  @Get('platform')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      "Vue d'ensemble de la plateforme (super_admin uniquement) : users, orgs, sessions, signups.",
  })
  platformKpis() {
    return this.analytics.platformAnalytics();
  }
}
