import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { OrganizationType, UserRole } from '@common/enums/role.enum';
import {
  AcceptInvitationDto,
  CreateInvitationDto,
  UpdateOrganizationDto,
} from './dto/super-admin-organizations.dto';
import {
  Organization,
  OrganizationDocument,
} from './schemas/organization.schema';
import { SuperAdminOrganizationsService } from './super-admin-organizations.service';

/**
 * Endpoints pour l'admin d'une organisation (gérer SES membres, SES invitations,
 * SES paramètres). Différent du super_admin qui gère TOUTES les orgs.
 */
@ApiTags('Organizations')
@ApiBearerAuth('bearerAuth')
@Controller('organizations/me')
export class OrgAdminController {
  constructor(
    @InjectModel(Organization.name)
    private readonly orgModel: Model<OrganizationDocument>,
    private readonly service: SuperAdminOrganizationsService,
  ) {}

  private async ensureAdminOfOrg(user: AuthenticatedUser): Promise<OrganizationDocument> {
    const org = await this.orgModel.findById(user.organizationId);
    if (!org) {
      throw new NotFoundException({
        code: 'organization_not_found',
        message: 'Organisation introuvable.',
      });
    }
    if (org.type === OrganizationType.PERSONAL) {
      throw new ForbiddenException({
        code: 'personal_org_has_no_admin',
        message:
          'Les organisations personnelles n\'ont pas d\'espace admin. Cette fonctionnalité est réservée aux centres, ONG et hôpitaux.',
      });
    }
    // Vérifie que l'utilisateur est owner ou dans adminIds
    const isOwner = String(org.ownerId) === user.userId;
    const isAdmin = (org.adminIds ?? []).some(
      (id) => String(id) === user.userId,
    );
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException({
        code: 'not_org_admin',
        message: 'Vous n\'êtes pas administrateur de cette organisation.',
      });
    }
    return org;
  }

  // ─── Settings org ─────────────────────────────────────
  @Patch()
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Mise à jour de mon organisation (admin de centre/ONG/hôpital uniquement).',
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateOrganizationDto,
  ) {
    await this.ensureAdminOfOrg(user);
    // L'admin de centre ne peut PAS changer le plan ni isActive (super_admin seulement)
    delete dto.plan;
    delete dto.isActive;
    return this.service.update(user.organizationId, dto, user.userId);
  }

  // ─── Membres ──────────────────────────────────────────
  @Get('members')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Membres de mon organisation.' })
  async members(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    await this.ensureAdminOfOrg(user);
    return this.service.listMembers(
      user.organizationId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  // ─── Invitations ─────────────────────────────────────
  @Get('invitations')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Invitations en cours pour mon organisation.' })
  async listInvitations(@CurrentUser() user: AuthenticatedUser) {
    await this.ensureAdminOfOrg(user);
    return this.service.listInvitations(user.organizationId);
  }

  @Post('invitations')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Inviter un médecin à rejoindre mon organisation. Retourne le token à transmettre.',
  })
  async createInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateInvitationDto,
  ) {
    await this.ensureAdminOfOrg(user);
    return this.service.createInvitation(user.organizationId, user.userId, dto);
  }

  @Delete('invitations/:invitationId')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Annuler une invitation.' })
  async cancelInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('invitationId') invitationId: string,
  ) {
    await this.ensureAdminOfOrg(user);
    await this.service.cancelInvitation(
      user.organizationId,
      invitationId,
      user.userId,
    );
  }
}
