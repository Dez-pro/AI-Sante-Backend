export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  apiPrefix: string;
  appUrl: string;
  corsOrigins: string[];
}

export interface MongoConfig {
  uri: string;
  dbName: string;
}

export interface JwtConfig {
  accessSecret: string;
  refreshSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
  superAdminAccessExpiresIn: string;
  superAdminRefreshExpiresIn: string;
}

export interface SecurityConfig {
  bcryptCost: number;
}

export interface I18nConfig {
  defaultLanguage: string;
  supportedLanguages: string[];
}

export default () => ({
  app: {
    nodeEnv: process.env.NODE_ENV,
    port: parseInt(process.env.PORT ?? '3000', 10),
    apiPrefix: process.env.API_PREFIX ?? '',
    appUrl: process.env.APP_URL,
    corsOrigins: (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  } as AppConfig,
  mongo: {
    uri: process.env.MONGO_URI,
    dbName: process.env.MONGO_DB_NAME,
  } as MongoConfig,
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN,
    superAdminAccessExpiresIn: process.env.JWT_SUPER_ADMIN_ACCESS_EXPIRES_IN,
    superAdminRefreshExpiresIn: process.env.JWT_SUPER_ADMIN_REFRESH_EXPIRES_IN,
  } as JwtConfig,
  security: {
    bcryptCost: parseInt(process.env.BCRYPT_COST ?? '12', 10),
  } as SecurityConfig,
  payments: {
    enforcementEnabled: process.env.PAYMENT_ENFORCEMENT_ENABLED === 'true',
  },
  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL ?? '60', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT ?? '120', 10),
  },
  i18n: {
    defaultLanguage: process.env.DEFAULT_LANGUAGE ?? 'fr',
    supportedLanguages: (process.env.SUPPORTED_LANGUAGES ?? 'fr,en')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  } as I18nConfig,
  otp: {
    devMode: process.env.OTP_DEV_MODE === 'true',
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID,
      authToken: process.env.TWILIO_AUTH_TOKEN,
      verifyServiceSid: process.env.TWILIO_VERIFY_SERVICE_SID,
    },
  },
  storage: {
    r2: {
      accountId: process.env.R2_ACCOUNT_ID,
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      bucketPrivate: process.env.R2_BUCKET_PRIVATE,
      bucketPublic: process.env.R2_BUCKET_PUBLIC,
      region: process.env.R2_REGION,
      endpoint: process.env.R2_ENDPOINT,
    },
    cloudinary: {
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      apiSecret: process.env.CLOUDINARY_API_SECRET,
    },
  },
  superAdmin: {
    allowedIps: (process.env.SUPER_ADMIN_ALLOWED_IPS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  },
  medicalKnowledge: {
    who: {
      clientId: process.env.WHO_ICD_CLIENT_ID,
      clientSecret: process.env.WHO_ICD_CLIENT_SECRET,
    },
    openfda: {
      apiKey: process.env.OPENFDA_API_KEY,
    },
  },
  llm: {
    primaryProvider: process.env.AI_PRIMARY_PROVIDER ?? 'claude',
    fallbackProvider: process.env.AI_FALLBACK_PROVIDER ?? 'openai',
    timeoutMs: parseInt(process.env.AI_TIMEOUT_MS ?? '15000', 10),
    transcriptionProvider: process.env.AI_TRANSCRIPTION_PROVIDER ?? 'openai',
    transcriptionModel:
      process.env.AI_TRANSCRIPTION_MODEL ?? 'gpt-4o-mini-transcribe',
    claude: {
      apiKey: process.env.ANTHROPIC_API_KEY,
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-5',
    },
    groq: {
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL ?? 'llama-3.1-8b-instant',
      transcriptionModel:
        process.env.GROQ_TRANSCRIPTION_MODEL ?? 'whisper-large-v3-turbo',
    },
    openai: {
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL ?? 'gpt-4o',
    },
  },
});
