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
import { UserRole } from '@common/enums/role.enum';
import {
  CreateTreatmentDto,
  LogMedicationDto,
  UpdateTreatmentDto,
} from './dto/treatment.dto';
import { TreatmentsService } from './treatments.service';

@ApiTags('Treatments')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.PATIENT)
@Controller('treatments')
export class TreatmentsController {
  constructor(private readonly service: TreatmentsService) {}

  @Get()
  @ApiOperation({ summary: 'Mes traitements actifs.' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listForPatient(user.userId);
  }

  @Get('logs')
  @ApiOperation({ summary: 'Historique de mes prises de médicaments.' })
  listLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Query('treatmentId') treatmentId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listLogs(
      user.userId,
      treatmentId,
      from,
      to,
      limit ? parseInt(limit, 10) : 100,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un traitement.' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.service.findOne(user.userId, id);
  }

  @Post()
  @ApiOperation({ summary: 'Ajouter un traitement à mon profil.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTreatmentDto,
  ) {
    return this.service.create(user.userId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Mettre à jour un traitement.' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateTreatmentDto,
  ) {
    return this.service.update(user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer un traitement (soft delete).' })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.service.softDelete(user.userId, id);
  }

  @Post(':id/log')
  @ApiOperation({
    summary: 'Enregistrer une prise (taken/missed/skipped).',
  })
  log(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: LogMedicationDto,
  ) {
    return this.service.logTake(user.userId, id, dto);
  }
}
