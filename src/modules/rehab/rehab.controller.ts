import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  MaxFileSizeValidator,
  NotFoundException,
  Param,
  ParseFilePipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '@common/decorators/current-user.decorator';
import { Roles } from '@common/decorators/roles.decorator';
import { UserRole } from '@common/enums/role.enum';
import {
  STORAGE_PROVIDER,
  StorageProvider,
} from '@modules/storage/storage.interface';
import {
  CompleteSessionDto,
  RetrySessionDto,
  SafetyCheckDto,
  StartSessionDto,
  SubmitToDoctorDto,
} from './dto/rehab.dto';
import { RehabService } from './services/rehab.service';

const ALLOWED_VIDEO_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
]);
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

@ApiTags('Rehab')
@ApiBearerAuth('bearerAuth')
@Roles(UserRole.PATIENT)
@Controller('rehab')
export class RehabController {
  constructor(
    private readonly rehab: RehabService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  // ─── Catalogue exercices ──────────────────────────────────
  @Get('exercises')
  @ApiOperation({ summary: 'Catalogue exercices (filtrable).' })
  listExercises(
    @Query('diseaseId') diseaseId?: string,
    @Query('category') category?: string,
    @Query('level') level?: string,
    @Query('vrOnly') vrOnly?: string,
  ) {
    return this.rehab.listExercises({
      diseaseId,
      category,
      level,
      vrOnly: vrOnly === 'true',
    });
  }

  @Get('exercises/:id')
  @ApiOperation({ summary: 'Détail d\'un exercice.' })
  getExercise(@Param('id') id: string) {
    return this.rehab.getExerciseById(id);
  }

  // ─── Programmes ───────────────────────────────────────────
  @Get('programs')
  @ApiOperation({ summary: 'Mes programmes (standards + customs assignés).' })
  listPrograms(
    @CurrentUser() user: AuthenticatedUser,
    @Query('diseaseId') diseaseId?: string,
  ) {
    return this.rehab.listPrograms(diseaseId, user.userId);
  }

  @Get('programs/:id')
  @ApiOperation({ summary: 'Détail d\'un programme.' })
  getProgram(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.rehab.getProgramById(id, user.userId);
  }

  @Get('programs/:id/progress')
  @ApiOperation({ summary: 'Ma progression (étapes débloquées, % complétion).' })
  getProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.rehab.getProgramProgress(id, user.userId);
  }

  // ─── SafetyGate ───────────────────────────────────────────
  @Post('safety-check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Évalue la sécurité d\'un exercice avant lancement.' })
  safetyCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SafetyCheckDto,
  ) {
    return this.rehab.safetyCheck(user.userId, dto.exerciseId);
  }

  // ─── Sessions ─────────────────────────────────────────────
  @Get('sessions')
  @ApiOperation({ summary: 'Mes sessions de rééducation (historique).' })
  listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('diseaseId') diseaseId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.rehab.listSessions(
      user.userId,
      { diseaseId, status, from, to },
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Démarre une session (SafetyGate ré-évalué côté serveur).' })
  startSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartSessionDto,
  ) {
    return this.rehab.startSession(user.userId, dto);
  }

  @Post('sessions/:id/complete')
  @ApiOperation({
    summary: 'Complète une session (auto-évaluation + détection auto cas urgents).',
  })
  completeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CompleteSessionDto,
  ) {
    return this.rehab.completeSession(user.userId, id, dto);
  }

  @Post('sessions/:id/abandon')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Abandonne une session en cours.' })
  async abandonSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    await this.rehab.abandonSession(user.userId, id, body?.reason);
  }

  // ─── Retry (si insatisfait) ───────────────────────────────
  @Post('sessions/:id/retry')
  @ApiOperation({
    summary:
      'Reprend l\'exercice si insatisfait (max 3/jour/exercice, ancienne marquée unsatisfied_retried).',
  })
  retrySession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RetrySessionDto,
  ) {
    return this.rehab.retrySession(user.userId, id, dto);
  }

  // ─── Vidéo ────────────────────────────────────────────────
  @Post('sessions/:id/video')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Upload la vidéo d\'exécution (MP4/WebM, max 50 Mo).',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        durationSeconds: { type: 'integer', example: 120 },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  async uploadVideo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
    @Body() body: { durationSeconds?: string },
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: MAX_VIDEO_BYTES })],
      }),
    )
    file: Express.Multer.File,
  ) {
    if (!ALLOWED_VIDEO_MIME.has(file.mimetype)) {
      throw new BadRequestException({
        code: 'invalid_video_type',
        message: 'Type de vidéo non supporté. Acceptés : MP4, WebM, QuickTime.',
      });
    }

    const uploaded = await this.storage.upload({
      buffer: file.buffer,
      fileName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      bucket: 'private',
      pathPrefix: `rehab-sessions/${user.userId}`,
    });

    const session = await this.rehab.attachVideo(user.userId, sessionId, {
      storageKey: uploaded.storageKey,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      durationSeconds: body.durationSeconds ? parseInt(body.durationSeconds, 10) : 0,
    });

    return {
      sessionId: session._id,
      video: session.video,
    };
  }

  @Get('sessions/:id/video/url')
  @ApiOperation({ summary: 'URL signée temporaire (5 min) pour relire ma vidéo.' })
  async getMyVideoUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
  ) {
    const key = await this.rehab.getSessionVideoKey(user.userId, sessionId);
    if (!key) {
      throw new NotFoundException({
        code: 'video_not_found',
        message: 'Aucune vidéo enregistrée pour cette session.',
      });
    }
    return this.storage.getSignedUrl({ storageKey: key, expiresInSeconds: 5 * 60 });
  }

  // ─── Soumission au médecin référent ──────────────────────
  @Post('sessions/:id/submit-to-doctor')
  @ApiOperation({
    summary: 'Soumet cette session à mon médecin référent pour relecture/verdict.',
  })
  submitToDoctor(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SubmitToDoctorDto,
  ) {
    return this.rehab.submitToDoctor(user.userId, id, dto);
  }
}
