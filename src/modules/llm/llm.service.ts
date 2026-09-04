import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LlmCompletionInput,
  LlmCompletionResult,
  LlmProvider,
  LlmProviderError,
} from './interfaces/llm-provider.interface';
import { ClaudeProvider } from './providers/claude.provider';
import { GroqProvider } from './providers/groq.provider';
import { OpenAiProvider } from './providers/openai.provider';

/**
 * Orchestrateur LLM — bascule automatique primary → fallback.
 *
 * Configuration via .env :
 *   AI_PRIMARY_PROVIDER=groq     # 'claude', 'groq' ou 'openai'
 *   AI_FALLBACK_PROVIDER=openai  # 'claude', 'groq', 'openai' ou 'none'
 *   AI_TIMEOUT_MS=15000
 *
 * Comportement :
 *   - Si primary OK → on retourne le résultat
 *   - Si primary échoue avec une erreur "retryable" (rate_limit, timeout, server_error)
 *     → bascule sur fallback
 *   - Si primary échoue avec une erreur "auth" ou "invalid_response" → pas de fallback,
 *     on propage (problème de config, à fixer)
 *   - Si fallback échoue aussi → 503 ServiceUnavailable au client
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly claude: ClaudeProvider,
    private readonly groq: GroqProvider,
    private readonly openai: OpenAiProvider,
  ) {}

  async complete(input: LlmCompletionInput): Promise<LlmCompletionResult> {
    const primaryName = this.config.get<string>('llm.primaryProvider') ?? 'claude';
    const fallbackName =
      this.config.get<string>('llm.fallbackProvider') ?? 'openai';

    const primary = this.resolveProvider(primaryName);
    const fallback =
      fallbackName === 'none' ? null : this.resolveProvider(fallbackName);

    if (!primary.isAvailable()) {
      // Le primary n'est pas configuré, on tente directement le fallback
      if (fallback && fallback.isAvailable()) {
        this.logger.warn(
          `Primary provider ${primary.name} unavailable (no key). Falling back to ${fallback.name}.`,
        );
        return this.tryProvider(fallback, input);
      }
      throw new ServiceUnavailableException({
        code: 'llm_not_configured',
        message: 'Aucun fournisseur IA configuré.',
      });
    }

    // Tentative primary
    try {
      const result = await this.tryProvider(primary, input);
      return result;
    } catch (err) {
      if (!(err instanceof LlmProviderError)) throw err;

      // Si non-retryable (auth, invalid_response) → on propage tel quel
      if (!err.isRetryable()) {
        this.logger.error(
          `Primary ${primary.name} failed (non-retryable: ${err.kind}): ${err.message}`,
        );
        throw new ServiceUnavailableException({
          code: 'llm_primary_failed',
          message: 'Service IA indisponible. Réessayez plus tard.',
        });
      }

      this.logger.warn(
        `Primary ${primary.name} failed (${err.kind}). Trying fallback.`,
      );

      if (!fallback || !fallback.isAvailable()) {
        throw new ServiceUnavailableException({
          code: 'llm_no_fallback',
          message: 'Service IA temporairement indisponible.',
        });
      }

      try {
        return await this.tryProvider(fallback, input);
      } catch (fallbackErr) {
        this.logger.error(
          `Fallback ${fallback.name} also failed: ${
            fallbackErr instanceof Error ? fallbackErr.message : fallbackErr
          }`,
        );
        throw new ServiceUnavailableException({
          code: 'llm_both_failed',
          message:
            'Service IA temporairement indisponible. Votre médecin reste disponible.',
        });
      }
    }
  }

  private async tryProvider(
    provider: LlmProvider,
    input: LlmCompletionInput,
  ): Promise<LlmCompletionResult> {
    const result = await provider.complete(input);
    this.logger.log(
      `LLM ${result.provider}/${result.model} → ${result.tokensIn}+${result.tokensOut} tokens (${result.latencyMs}ms)`,
    );
    return result;
  }

  private resolveProvider(name: string): LlmProvider {
    switch (name) {
      case 'claude':
        return this.claude;
      case 'groq':
        return this.groq;
      case 'openai':
        return this.openai;
      default:
        throw new Error(`Unknown LLM provider: ${name}`);
    }
  }
}
