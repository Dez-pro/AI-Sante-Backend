import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LlmCompletionInput,
  LlmCompletionResult,
  LlmProvider,
  LlmProviderError,
} from '../interfaces/llm-provider.interface';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

@Injectable()
export class ClaudeProvider implements LlmProvider {
  private readonly logger = new Logger(ClaudeProvider.name);
  readonly name = 'claude';
  readonly defaultModel: string;

  constructor(private readonly config: ConfigService) {
    this.defaultModel =
      this.config.get<string>('llm.claude.model') ?? 'claude-sonnet-4-5';
  }

  isAvailable(): boolean {
    return !!this.config.get<string>('llm.claude.apiKey');
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionResult> {
    const apiKey = this.config.get<string>('llm.claude.apiKey');
    if (!apiKey) {
      throw new LlmProviderError(this.name, 'auth', 'Claude API key not configured.');
    }

    const timeoutMs = this.config.get<number>('llm.timeoutMs') ?? 15000;
    const model = this.defaultModel;

    const body = {
      model,
      max_tokens: input.maxTokens ?? 1000,
      temperature: input.temperature ?? 0.3,
      system: input.systemPrompt,
      messages: input.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content })),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': API_VERSION,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        const kind = this.classifyError(response.status);
        throw new LlmProviderError(
          this.name,
          kind,
          `Claude API HTTP ${response.status}: ${text.slice(0, 200)}`,
        );
      }

      const data = (await response.json()) as any;
      const text = (data.content?.[0]?.text ?? '').toString();
      if (!text) {
        throw new LlmProviderError(
          this.name,
          'invalid_response',
          'Claude returned empty response',
        );
      }

      return {
        text,
        provider: this.name,
        model,
        tokensIn: data.usage?.input_tokens ?? 0,
        tokensOut: data.usage?.output_tokens ?? 0,
        latencyMs: Date.now() - start,
      };
    } catch (err: any) {
      clearTimeout(timer);
      if (err instanceof LlmProviderError) throw err;
      if (err?.name === 'AbortError') {
        throw new LlmProviderError(this.name, 'timeout', 'Claude request timed out');
      }
      throw new LlmProviderError(
        this.name,
        'unknown',
        err instanceof Error ? err.message : String(err),
        err,
      );
    }
  }

  private classifyError(
    status: number,
  ): 'rate_limit' | 'auth' | 'server_error' | 'invalid_response' | 'unknown' {
    if (status === 401 || status === 403) return 'auth';
    if (status === 429) return 'rate_limit';
    if (status >= 500) return 'server_error';
    if (status >= 400) return 'invalid_response';
    return 'unknown';
  }
}
