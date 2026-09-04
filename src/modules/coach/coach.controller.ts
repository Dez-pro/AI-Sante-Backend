import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { CoachService } from './coach.service';

@ApiTags('Coach')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.PATIENT)
@Controller('coach')
export class CoachController {
  constructor(private readonly coach: CoachService) {}

  @Get('messages')
  @ApiOperation({ summary: 'Ma boîte de messages du Coach IA.' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    return this.coach.list(user.userId, limit ? parseInt(limit, 10) : 30);
  }

  @Get('messages/unacknowledged-count')
  @ApiOperation({ summary: 'Nombre de messages non encore consultés (pour le badge).' })
  async count(@CurrentUser() user: AuthenticatedUser) {
    return { count: await this.coach.countUnacknowledged(user.userId) };
  }

  @Post('messages/:id/acknowledge')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marquer un message comme consulté.' })
  async acknowledge(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    await this.coach.acknowledge(id, user.userId);
  }
}
