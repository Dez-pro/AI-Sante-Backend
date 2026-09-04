import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { OrganizationType, UserRole } from '@common/enums/role.enum';
import {
  CreateInvitationDto,
  CreateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from './dto/super-admin-organizations.dto';
import { SuperAdminOrganizationsService } from './super-admin-organizations.service';

@ApiTags('SuperAdmin')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.SUPER_ADMIN)
@Controller('super-admin/organizations')
export class SuperAdminOrganizationsController {
  constructor(private readonly service: SuperAdminOrganizationsService) {}

  @Get()
  @ApiOperation({ summary: 'Liste paginée des organisations.' })
  list(
    @Query('type') type?: OrganizationType,
    @Query('country') country?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.list({
      type,
      country,
      q,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d\'une organisation.' })
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Post()
  @ApiOperation({
    summary:
      'Créer une organisation (centre/ONG/hôpital) + son compte admin initial.',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrganizationDto,
  ) {
    return this.service.create(dto, user.userId);
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Mise à jour (name, city, plan, isActive). Pour suspendre, utiliser /suspend.',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.service.update(id, dto, user.userId);
  }

  @Post(':id/suspend')
  @ApiOperation({ summary: 'Suspendre une organisation (avec motif).' })
  suspend(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SuspendOrganizationDto,
  ) {
    return this.service.suspend(id, dto, user.userId);
  }

  @Get(':id/members')
  @ApiOperation({ summary: 'Membres d\'une organisation.' })
  members(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listMembers(
      id,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  // Invitations (le super_admin peut aussi inviter directement)
  @Get(':id/invitations')
  @ApiOperation({ summary: 'Invitations en cours pour cette organisation.' })
  listInvitations(@Param('id') id: string) {
    return this.service.listInvitations(id);
  }

  @Post(':id/invitations')
  @ApiOperation({ summary: 'Créer une invitation pour un médecin.' })
  createInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.service.createInvitation(id, user.userId, dto);
  }

  @Delete(':id/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Annuler une invitation.' })
  async cancelInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('invitationId') invitationId: string,
  ) {
    await this.service.cancelInvitation(id, invitationId, user.userId);
  }
}
