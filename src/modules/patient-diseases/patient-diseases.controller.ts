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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import {
  AddPatientDiseaseDto,
  UpdatePatientDiseaseDto,
} from './dto/patient-disease.dto';
import { PatientDiseasesService } from './patient-diseases.service';

@ApiTags('PatientDiseases')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.PATIENT)
@Controller('patient-diseases')
export class PatientDiseasesController {
  constructor(private readonly service: PatientDiseasesService) {}

  @Get()
  @ApiOperation({ summary: 'Mes maladies actives/passées.' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listForPatient(user.userId);
  }

  @Post()
  @ApiOperation({ summary: 'Activer le suivi d’une maladie sur mon profil.' })
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddPatientDiseaseDto,
  ) {
    return this.service.add(user.userId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Mise à jour de ce suivi (statut, sévérité, notes).' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdatePatientDiseaseDto,
  ) {
    return this.service.update(user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Retirer ce suivi.' })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.service.remove(user.userId, id);
  }
}
