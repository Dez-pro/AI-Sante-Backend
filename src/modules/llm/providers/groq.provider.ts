import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LlmCompletionInput,
  LlmCompletionResult,
  LlmProvider,
  LlmProviderError,
} from '../interfaces/llm-provider.interface';

const API_URL = 'https://api.groq.com/openai/v1/chat/completions';

@Injectable()
export class GroqProvider implements LlmProvider {
  readonly name = 'groq';
  readonly defaultModel: string;

  constructor(private readonly config: ConfigService) {
    this.defaultModel =
      this.config.get<string>('llm.groq.model') ?? 'llama-3.1-8b-instant';
  }

  isAvailable(): boolean {
    return !!this.config.get<string>('llm.groq.apiKey');
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionResult> {
    const apiKey = this.config.get<string>('llm.groq.apiKey');
    if (!apiKey) {
      throw new LlmProviderError(this.name, 'auth', 'Groq API key not configured.');
    }

    const timeoutMs = this.config.get<number>('llm.timeoutMs') ?? 15000;
    const model = this.defaultModel;
    const messages = [
      { role: 'system', content: input.systemPrompt },
      ...input.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: input.temperature ?? 0.3,
      max_tokens: input.maxTokens ?? 1000,
    };
    if (input.responseFormat === 'json') {
      body.response_format = { type: 'json_object' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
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
          `Groq API HTTP ${response.status}: ${text.slice(0, 200)}`,
        );
      }

      const data = (await response.json()) as any;
      const text = (data.choices?.[0]?.message?.content ?? '').toString();
      if (!text) {
        throw new LlmProviderError(
          this.name,
          'invalid_response',
          'Groq returned empty response',
        );
      }

      return {
        text,
        provider: this.name,
        model,
        tokensIn: data.usage?.prompt_tokens ?? 0,
        tokensOut: data.usage?.completion_tokens ?? 0,
        latencyMs: Date.now() - start,
      };
    } catch (err: any) {
      clearTimeout(timer);
      if (err instanceof LlmProviderError) throw err;
      if (err?.name === 'AbortError') {
        throw new LlmProviderError(this.name, 'timeout', 'Groq request timed out');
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
