import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import { AcceptInvitationDto } from './dto/super-admin-organizations.dto';
import { SuperAdminOrganizationsService } from './super-admin-organizations.service';

@ApiTags('Organizations')
@Controller('organizations/invitations')
export class InvitationAcceptanceController {
  constructor(private readonly service: SuperAdminOrganizationsService) {}

  @Post('accept')
  @ApiBearerAuth('bearerAuth')
  @Roles(UserRole.MEDECIN)
  @ApiOperation({
    summary:
      'Accepter une invitation (médecin connecté). Migre l\'utilisateur dans la nouvelle organisation.',
  })
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AcceptInvitationDto,
  ) {
    return this.service.acceptInvitation(dto.token, user.userId);
  }
}
