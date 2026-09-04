import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const logger = new Logger('Bootstrap');
  const config = app.get(ConfigService);

  const port = config.get<number>('app.port') ?? 3000;
  const apiPrefix = config.get<string>('app.apiPrefix') ?? '';
  const corsOrigins = config.get<string[]>('app.corsOrigins') ?? [];
  const nodeEnv = config.get<string>('app.nodeEnv');

  // Sécurité HTTP
  app.use(helmet());
  app.use(compression());

  // CORS
  app.enableCors({
    origin: corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
  });

  // Préfixe global d'API (vide = routes à la racine)
  if (apiPrefix && apiPrefix.length > 0) {
    app.setGlobalPrefix(apiPrefix);
  }

  // Trust proxy (pour récupérer la vraie IP derrière un load balancer)
  app.set('trust proxy', 1);

  // Validation globale
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Swagger (désactivé en prod sauf si SWAGGER_ENABLED=true)
  if (nodeEnv !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AI-Sante API')
      .setDescription(
        'API REST du backend AI-Sante. Source de vérité : `docs/02-openapi.yaml`.',
      )
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Access token JWT obtenu via /auth/login',
        },
        'bearerAuth',
      )
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    const docsPath = apiPrefix ? `${apiPrefix}/docs` : 'docs';
    SwaggerModule.setup(docsPath, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
    logger.log(`📘 Swagger UI: http://localhost:${port}/${docsPath}`);
  }

  // Graceful shutdown
  app.enableShutdownHooks();

  await app.listen(port);
  const base = apiPrefix ? `:${port}/${apiPrefix}` : `:${port}`;
  logger.log(`🚀 AI-Sante backend listening on ${base} (env=${nodeEnv})`);
}

bootstrap().catch((err) => {

  console.error('Fatal error during bootstrap:', err);
  process.exit(1);
});
