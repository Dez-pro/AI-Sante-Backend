import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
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
import { RequireDoctorStatus } from '@common/guards/doctor-status.guard';
import { DoctorStatus, UserRole } from '@common/enums/role.enum';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '@modules/storage/storage.interface';
import { DoctorVerdictDto } from './dto/rehab.dto';
import { RehabService } from './services/rehab.service';

/**
 * Boîte de réception médecin pour les sessions de rééducation soumises.
 * Réservé aux médecins VERIFIED.
 */
@ApiTags('Doctors')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.MEDECIN)
@RequireDoctorStatus(DoctorStatus.VERIFIED)
@Controller('doctor/sessions')
export class DoctorRehabController {
  constructor(
    private readonly rehab: RehabService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  @Get('pending-review')
  @ApiOperation({
    summary:
      'Sessions soumises en attente de mon verdict (champs masqués selon le consent scope du patient).',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.rehab.getMaskedPendingReviewsForDoctor(
      user.userId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d\'une session soumise (avec patient populé).' })
  getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.rehab.getSubmittedSessionForDoctor(user.userId, id);
  }

  @Get(':id/video/url')
  @ApiOperation({ summary: 'URL signée temporaire pour visionner la vidéo patient.' })
  async getVideoUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const key = await this.rehab.getSubmittedVideoKeyForDoctor(user.userId, id);
    if (!key) {
      throw new NotFoundException({
        code: 'video_not_found',
        message: 'Aucune vidéo n\'a été soumise pour cette session.',
      });
    }
    return this.storage.getSignedUrl({ storageKey: key, expiresInSeconds: 10 * 60 });
  }

  @Post(':id/verdict')
  @ApiOperation({
    summary:
      'Rendre un verdict (correct / to_improve / incorrect) + commentaire + recommandations.',
  })
  verdict(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DoctorVerdictDto,
  ) {
    return this.rehab.setVerdict(user.userId, id, dto);
  }
}
