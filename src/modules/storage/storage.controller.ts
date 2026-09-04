import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '@common/decorators/public.decorator';
import { LocalStorageProvider } from './providers/local-storage.provider';

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  mp4: 'audio/mp4',
  mpeg: 'audio/mpeg',
  mpga: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
};

function inferContentType(storageKey: string): string {
  const extension = storageKey.split('.').pop()?.toLowerCase() ?? '';
  return AUDIO_CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

/**
 * Endpoint de récupération des fichiers locaux signés (dev uniquement).
 * En prod (R2), les signed URLs pointent directement vers le bucket privé : ce
 * controller est mort. On le marque @Public car la sécurité est dans le HMAC.
 */
@ApiTags('Media')
@Controller('storage')
export class StorageController {
  constructor(private readonly local: LocalStorageProvider) {}

  @Public()
  @Get('local')
  @ApiOperation({ summary: 'Récupère un fichier local via URL signée HMAC (dev).' })
  async getLocal(
    @Query('key') key: string,
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    if (!key || !exp || !sig) {
      throw new BadRequestException({
        code: 'invalid_signed_url',
        message: 'URL signée invalide.',
      });
    }
    const expNum = parseInt(exp, 10);
    if (!this.local.verifySignature(key, expNum, sig)) {
      throw new BadRequestException({
        code: 'invalid_signed_url',
        message: 'Signature URL invalide ou expirée.',
      });
    }
    const { buffer } = await this.local.readFile(key);
    res.setHeader('Content-Type', inferContentType(key));
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  }
}
