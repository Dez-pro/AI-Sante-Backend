/**
 * Contrat commun pour tous les fournisseurs LLM (Claude, OpenAI, etc.).
 * Permet de basculer transparentement entre providers.
 */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletionInput {
  /** Instructions système (rôle, contraintes, format de sortie). */
  systemPrompt: string;
  /** Liste des messages (user, assistant, user...). */
  messages: LlmMessage[];
  /** Température (0 = déterministe, 1 = créatif). Défaut 0.3 pour notre cas médical. */
  temperature?: number;
  /** Tokens max en sortie. Défaut 1000. */
  maxTokens?: number;
  /** Format de réponse imposé ('text' | 'json'). Optionnel. */
  responseFormat?: 'text' | 'json';
}

export interface LlmCompletionResult {
  text: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}

export interface LlmProvider {
  /** Identifiant du provider ('claude', 'openai'...). */
  readonly name: string;
  /** Modèle utilisé par défaut. */
  readonly defaultModel: string;
  /** Vrai si la clé d'API est configurée. */
  isAvailable(): boolean;
  /** Appel principal. */
  complete(input: LlmCompletionInput): Promise<LlmCompletionResult>;
}

export class LlmProviderError extends Error {
  constructor(
    public readonly provider: string,
    public readonly kind:
      | 'rate_limit'
      | 'auth'
      | 'timeout'
      | 'server_error'
      | 'invalid_response'
      | 'unknown',
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'LlmProviderError';
  }

  /** Une erreur "retryable" déclenche le fallback. */
  isRetryable(): boolean {
    return (
      this.kind === 'rate_limit' ||
      this.kind === 'timeout' ||
      this.kind === 'server_error'
    );
  }
}
