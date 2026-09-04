import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const OPENAI_TRANSCRIPTION_URL = 'https://api.openai.com/v1/audio/transcriptions';
const GROQ_TRANSCRIPTION_URL =
  'https://api.groq.com/openai/v1/audio/transcriptions';
type TranscriptionProvider = 'openai' | 'groq';

export interface AudioTranscriptionInput {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

export interface AudioTranscriptionResult {
  text: string;
  provider: string;
  model: string;
  language?: string | null;
}

@Injectable()
export class AudioTranscriptionService {
  constructor(private readonly config: ConfigService) {}

  async transcribe(
    input: AudioTranscriptionInput,
  ): Promise<AudioTranscriptionResult> {
    const provider = this.resolveProvider();
    const apiKey = this.apiKeyFor(provider);
    if (!apiKey) {
      throw new ServiceUnavailableException({
        code: 'transcription_not_configured',
        message: 'La transcription vocale n est pas configuree.',
      });
    }

    const model = this.modelFor(provider);
    const timeoutMs = this.config.get<number>('llm.timeoutMs') ?? 15000;
    const form = new FormData();
    form.append('model', model);
    form.append('response_format', 'json');
    form.append(
      'prompt',
      'Transcris fidelement ce message vocal medical. Ne resume pas, ne corrige pas le sens et ne donne aucun conseil medical.',
    );
    const bytes = input.buffer.buffer.slice(
      input.buffer.byteOffset,
      input.buffer.byteOffset + input.buffer.byteLength,
    ) as ArrayBuffer;
    form.append('file', new Blob([bytes], { type: input.mimeType }), input.fileName);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(this.urlFor(provider), {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new BadRequestException({
          code: 'transcription_failed',
          message: 'La transcription du vocal a echoue.',
          details: [
            {
              code: `${provider}_${response.status}`,
              provider,
              message: body.slice(0, 200),
            },
          ],
        });
      }

      const data = (await response.json()) as {
        text?: string;
        language?: string | null;
      };
      const text = data.text?.trim();
      if (!text) {
        throw new BadRequestException({
          code: 'transcription_empty',
          message: 'Aucun texte n a pu etre extrait du vocal.',
        });
      }

      return {
        text,
        provider,
        model,
        language: data.language ?? null,
      };
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new ServiceUnavailableException({
          code: 'transcription_timeout',
          message: 'La transcription vocale a expire. Reessayez plus tard.',
        });
      }
      throw err;
    }
  }

  private resolveProvider(): TranscriptionProvider {
    const configured =
      this.config.get<string>('llm.transcriptionProvider') ?? 'openai';
    return configured === 'groq' ? 'groq' : 'openai';
  }

  private apiKeyFor(provider: TranscriptionProvider): string | undefined {
    if (provider === 'groq') return this.config.get<string>('llm.groq.apiKey');
    return this.config.get<string>('llm.openai.apiKey');
  }

  private modelFor(provider: TranscriptionProvider): string {
    if (provider === 'groq') {
      return (
        this.config.get<string>('llm.groq.transcriptionModel') ??
        'whisper-large-v3-turbo'
      );
    }
    return (
      this.config.get<string>('llm.transcriptionModel') ??
      'gpt-4o-mini-transcribe'
    );
  }

  private urlFor(provider: TranscriptionProvider): string {
    return provider === 'groq' ? GROQ_TRANSCRIPTION_URL : OPENAI_TRANSCRIPTION_URL;
  }
}
