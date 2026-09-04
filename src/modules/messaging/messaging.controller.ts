import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MaxFileSizeValidator,
  Param,
  ParseFilePipe,
  Patch,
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
import {
  CreateThreadDto,
  EditMessageDto,
  SendMessageDto,
  SendVoiceMessageDto,
} from './dto/messaging.dto';
import { MessagingService } from './messaging.service';

const ALLOWED_VOICE_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]);
const MAX_VOICE_BYTES = 15 * 1024 * 1024;

function normalizeAudioMimeType(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() || mimeType;
}

@ApiTags('Messaging')
@ApiBearerAuth('bearerAuth')
@Controller('messaging')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get('threads')
  @ApiOperation({ summary: 'Mes conversations.' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.messaging.listThreads(user.userId);
  }

  @Post('threads')
  @ApiOperation({
    summary:
      'Crée (ou récupère) une conversation avec un destinataire. Échoue si consent messaging absent.',
  })
  createThread(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateThreadDto,
  ) {
    return this.messaging.getOrCreateThread(
      user.userId,
      user.role,
      dto.recipientId,
    );
  }

  @Get('threads/:id/messages')
  @ApiOperation({ summary: 'Messages d\'une conversation (paginés à rebours).' })
  listMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') threadId: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messaging.listMessages(threadId, user.userId, {
      before,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Post('threads/:id/messages')
  @ApiOperation({ summary: 'Envoyer un message.' })
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') threadId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messaging.send(threadId, user.userId, dto.content);
  }

  @Patch('threads/:threadId/messages/:messageId')
  @ApiOperation({
    summary: 'Modifier un message texte dans les 10 minutes suivant son envoi.',
  })
  editMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Param('messageId') messageId: string,
    @Body() dto: EditMessageDto,
  ) {
    return this.messaging.editTextMessage(
      threadId,
      messageId,
      user.userId,
      dto.content,
    );
  }

  @Post('threads/:id/voice')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Envoyer un message vocal.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        durationSeconds: {
          type: 'integer',
          minimum: 1,
          maximum: 600,
          example: 24,
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  async sendVoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') threadId: string,
    @Body() dto: SendVoiceMessageDto,
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: MAX_VOICE_BYTES })],
      }),
    )
    file: Express.Multer.File,
  ) {
    const mimeType = normalizeAudioMimeType(file.mimetype);
    if (!ALLOWED_VOICE_MIME_TYPES.has(mimeType)) {
      throw new BadRequestException({
        code: 'invalid_voice_type',
        message: 'Type audio non supporte.',
      });
    }

    return this.messaging.sendVoice(
      threadId,
      user.userId,
      {
        buffer: file.buffer,
        originalname: file.originalname,
        mimetype: mimeType,
        size: file.size,
      },
      dto.durationSeconds ?? 0,
    );
  }

  @Get('threads/:threadId/messages/:messageId/voice/url')
  @ApiOperation({ summary: 'URL signee temporaire pour lire un vocal.' })
  getVoiceUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messaging.getVoiceSignedUrl(threadId, messageId, user.userId);
  }

  @Post('threads/:threadId/messages/:messageId/transcription')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Transcrire un message vocal en texte, a la demande.',
  })
  transcribeVoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messaging.transcribeVoice(threadId, messageId, user.userId);
  }

  @Post('threads/:id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marquer la conversation comme lue.' })
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') threadId: string,
  ) {
    await this.messaging.markThreadRead(threadId, user.userId);
  }
}
