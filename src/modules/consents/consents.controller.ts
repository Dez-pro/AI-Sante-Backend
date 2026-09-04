import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import { ConsentsService } from './consents.service';
import { GrantConsentDto } from './dto/consent.dto';

@ApiTags('Consents')
@ApiBearerAuth('bearerAuth')
@Controller('consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get()
  @Roles(UserRole.PATIENT)
  @ApiOperation({ summary: 'Mes consentements de partage avec des médecins.' })
  myConsents(@CurrentUser() user: AuthenticatedUser) {
    return this.consents.listForPatient(user.userId);
  }

  @Post('with-doctor/:doctorId')
  @Roles(UserRole.PATIENT)
  @ApiOperation({
    summary:
      'Définir/mettre à jour le scope de partage avec un médecin. Statut GRANTED si au moins une case true, REVOKED sinon.',
  })
  grant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('doctorId') doctorId: string,
    @Body() dto: GrantConsentDto,
  ) {
    return this.consents.grantOrUpdate(user.userId, doctorId, dto.scope);
  }

  @Delete('with-doctor/:doctorId')
  @Roles(UserRole.PATIENT)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Révoquer tout partage avec ce médecin.' })
  async revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('doctorId') doctorId: string,
  ) {
    await this.consents.revoke(user.userId, doctorId);
  }

  // Côté médecin : vue de mes patients consentants
  @Get('granted-to-me')
  @Roles(UserRole.MEDECIN)
  @ApiOperation({ summary: 'Liste des patients qui m\'ont accordé un consentement.' })
  patientsGranted(@CurrentUser() user: AuthenticatedUser) {
    return this.consents.listGrantedForDoctor(user.userId);
  }
}
