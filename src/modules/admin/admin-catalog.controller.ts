import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import { AuditService } from '@modules/audit/audit.service';
import { DiseasesService } from '@modules/diseases/diseases.service';
import { MedicationsService } from '@modules/medications/medications.service';

@ApiTags('Admin')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/catalog')
export class AdminCatalogController {
  constructor(
    private readonly diseases: DiseasesService,
    private readonly meds: MedicationsService,
    private readonly audit: AuditService,
  ) {}

  // ─── Diseases ──────────────────────────────────────────────
  @Get('diseases')
  @ApiOperation({
    summary: 'Liste des maladies (inclus inactives pour validation).',
  })
  async listDiseases(@Query('search') search?: string) {
    return this.diseases.list({ search, includeInactive: true });
  }

  @Patch('diseases/:id/activate')
  @ApiOperation({ summary: 'Activer une maladie pour exposition aux patients.' })
  async activateDisease(
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.diseases.setActive(id, body.isActive, admin.userId);
    await this.audit.log({
      action: body.isActive ? 'disease.activate' : 'disease.deactivate',
      targetType: 'disease',
      targetId: id,
      payload: { code: result.code },
    });
    return result;
  }

  // ─── Medications ───────────────────────────────────────────
  @Get('medications/pending')
  @ApiOperation({ summary: 'Médicaments en attente de validation admin.' })
  async listPendingMeds(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.meds.listPendingValidation(
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Patch('medications/:id/activate')
  @ApiOperation({ summary: 'Activer un médicament pour exposition aux patients.' })
  async activateMed(
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    const result = await this.meds.setActive(id, body.isActive, admin.userId);
    await this.audit.log({
      action: body.isActive ? 'medication.activate' : 'medication.deactivate',
      targetType: 'medication',
      targetId: id,
      payload: { inn: result.inn },
    });
    return result;
  }
}
