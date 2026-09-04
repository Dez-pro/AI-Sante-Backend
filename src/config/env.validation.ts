import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3000),
  API_PREFIX: Joi.string().allow('').default(''),
  APP_URL: Joi.string().uri().required(),

  CORS_ORIGINS: Joi.string().default(''),

  MONGO_URI: Joi.string().uri({ scheme: ['mongodb', 'mongodb+srv'] }).required(),
  MONGO_DB_NAME: Joi.string().required(),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('30d'),
  JWT_SUPER_ADMIN_ACCESS_EXPIRES_IN: Joi.string().default('5m'),
  JWT_SUPER_ADMIN_REFRESH_EXPIRES_IN: Joi.string().default('24h'),

  BCRYPT_COST: Joi.number().min(10).max(15).default(12),

  // Kill-switch : activation des limites/restrictions de plan SaaS.
  // En V1, on veut une plateforme entièrement accessible (objectif démo + accessibilité).
  // Sera passé à `true` en V2 quand l'intégration paiement sera prête.
  PAYMENT_ENFORCEMENT_ENABLED: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(false),

  THROTTLE_TTL: Joi.number().default(60),
  THROTTLE_LIMIT: Joi.number().default(120),

  DEFAULT_LANGUAGE: Joi.string().default('fr'),
  SUPPORTED_LANGUAGES: Joi.string().default('fr,en'),

  // Optional in dev
  TWILIO_ACCOUNT_SID: Joi.string().allow('').optional(),
  TWILIO_AUTH_TOKEN: Joi.string().allow('').optional(),
  TWILIO_VERIFY_SERVICE_SID: Joi.string().allow('').optional(),
  OTP_DEV_MODE: Joi.boolean().truthy('true').falsy('false').default(true),

  R2_ACCOUNT_ID: Joi.string().allow('').optional(),
  R2_ACCESS_KEY_ID: Joi.string().allow('').optional(),
  R2_SECRET_ACCESS_KEY: Joi.string().allow('').optional(),
  R2_BUCKET_PRIVATE: Joi.string().default('ai-sante-private'),
  R2_BUCKET_PUBLIC: Joi.string().default('ai-sante-public'),
  R2_REGION: Joi.string().default('auto'),
  R2_ENDPOINT: Joi.string().allow('').optional(),

  CLOUDINARY_CLOUD_NAME: Joi.string().allow('').optional(),
  CLOUDINARY_API_KEY: Joi.string().allow('').optional(),
  CLOUDINARY_API_SECRET: Joi.string().allow('').optional(),

  // Medical Knowledge Providers
  WHO_ICD_CLIENT_ID: Joi.string().allow('').optional(),
  WHO_ICD_CLIENT_SECRET: Joi.string().allow('').optional(),
  OPENFDA_API_KEY: Joi.string().allow('').optional(),

  // LLM Providers (reformulation IA + messages de soutien)
  AI_PRIMARY_PROVIDER: Joi.string().valid('claude', 'groq', 'openai').default('claude'),
  AI_FALLBACK_PROVIDER: Joi.string().valid('claude', 'groq', 'openai', 'none').default('openai'),
  AI_TIMEOUT_MS: Joi.number().default(15000),
  AI_TRANSCRIPTION_PROVIDER: Joi.string().valid('openai', 'groq').default('openai'),
  AI_TRANSCRIPTION_MODEL: Joi.string().default('gpt-4o-mini-transcribe'),
  ANTHROPIC_API_KEY: Joi.string().allow('').optional(),
  ANTHROPIC_MODEL: Joi.string().default('claude-sonnet-4-5'),
  GROQ_API_KEY: Joi.string().allow('').optional(),
  GROQ_MODEL: Joi.string().default('llama-3.1-8b-instant'),
  GROQ_TRANSCRIPTION_MODEL: Joi.string().default('whisper-large-v3-turbo'),
  OPENAI_API_KEY: Joi.string().allow('').optional(),
  OPENAI_MODEL: Joi.string().default('gpt-4o'),

  // Seed-only, not required at runtime
  SUPER_ADMIN_FIRST_NAME: Joi.string().allow('').optional(),
  SUPER_ADMIN_LAST_NAME: Joi.string().allow('').optional(),
  SUPER_ADMIN_PHONE_E164: Joi.string().allow('').optional(),
  SUPER_ADMIN_EMAIL: Joi.string().allow('').optional(),
  SUPER_ADMIN_PASSWORD: Joi.string().allow('').optional(),
  SUPER_ADMIN_ALLOWED_IPS: Joi.string().allow('').optional(),

  SMTP_HOST: Joi.string().allow('').optional(),
  SMTP_PORT: Joi.number().optional(),
  SMTP_USER: Joi.string().allow('').optional(),
  SMTP_PASS: Joi.string().allow('').optional(),
  SMTP_FROM: Joi.string().allow('').optional(),
});
