import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Résout le chemin des fichiers i18n.
 * - En prod (node dist/main.js) : dist/i18n (copié par nest-cli assets)
 * - En dev (nest start --watch) : si dist/i18n absent (rebuild en cours), fallback src/i18n
 */
function resolveI18nPath(): string {
  const distPath = path.join(__dirname, '/i18n/');
  if (fs.existsSync(distPath)) return distPath;
  const srcPath = path.resolve(process.cwd(), 'src/i18n/');
  if (fs.existsSync(srcPath)) return srcPath;
  // Dernier recours : on retourne le chemin dist quand même (le loader gérera)
  return distPath;
}
import {
  AcceptLanguageResolver,
  HeaderResolver,
  I18nModule,
  QueryResolver,
} from 'nestjs-i18n';

import { CommonModule } from './common/common.module';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import configuration from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { AdminModule } from './modules/admin/admin.module';
import { AuditModule } from './modules/audit/audit.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuthModule } from './modules/auth/auth.module';
import { CoachModule } from './modules/coach/coach.module';
import { ConsentsModule } from './modules/consents/consents.module';
import { DiseasesModule } from './modules/diseases/diseases.module';
import { DoctorsModule } from './modules/doctors/doctors.module';
import { HealthModule } from './modules/health/health.module';
import { LlmModule } from './modules/llm/llm.module';
import { MedicalKnowledgeModule } from './modules/medical-knowledge/medical-knowledge.module';
import { MedicationsModule } from './modules/medications/medications.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PatientDiseasesModule } from './modules/patient-diseases/patient-diseases.module';
import { PlansModule } from './modules/plans/plans.module';
import { RehabModule } from './modules/rehab/rehab.module';
import { StorageModule } from './modules/storage/storage.module';
import { TreatmentsModule } from './modules/treatments/treatments.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('mongo.uri'),
        dbName: config.get<string>('mongo.dbName'),
        // Connexion non bloquante : NestFactory.create() ne doit pas attendre Mongo
        // pour se résoudre, sinon app.listen() n'est jamais atteint à temps et les
        // plateformes type Render tuent le process avant même que le port s'ouvre
        // (ex. Atlas M0 en pause, IP non whitelistée, etc.). Mongoose continue de
        // se (re)connecter en tâche de fond ; les requêtes sont bufferisées entre-temps.
        lazyConnection: true,
        // Atlas M0 peut se mettre en pause après inactivité → on laisse le temps au cluster de redémarrer.
        serverSelectionTimeoutMS: 30000,
        connectTimeoutMS: 30000,
        socketTimeoutMS: 60000,
        // Heartbeat plus court pour détecter rapidement les soucis
        heartbeatFrequencyMS: 10000,
        // Retry automatique sur les opérations idempotentes (find, count, etc.)
        retryReads: true,
        retryWrites: true,
        maxPoolSize: 10,
        minPoolSize: 1,
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: (config.get<number>('throttle.ttl') ?? 60) * 1000,
          limit: config.get<number>('throttle.limit') ?? 120,
        },
      ],
    }),
    I18nModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        fallbackLanguage: config.get<string>('i18n.defaultLanguage') ?? 'fr',
        loaderOptions: {
          path: resolveI18nPath(),
          // Watch désactivé : double watch (i18n + nest-cli) pendant rebuild
          // = ENOENT répétés dans les logs sans valeur fonctionnelle.
          watch: false,
        },
      }),
      resolvers: [
        new QueryResolver(['lang']),
        new HeaderResolver(['x-lang']),
        AcceptLanguageResolver,
      ],
    }),
    ScheduleModule.forRoot(),
    CommonModule,
    StorageModule,
    LlmModule,
    NotificationsModule,
    ConsentsModule,
    PlansModule,
    MedicalKnowledgeModule,
    AuditModule,
    OrganizationsModule,
    UsersModule,
    DoctorsModule,
    AuthModule,
    AdminModule,
    DiseasesModule,
    PatientDiseasesModule,
    MedicationsModule,
    TreatmentsModule,
    CoachModule,
    RehabModule,
    AppointmentsModule,
    MessagingModule,
    AnalyticsModule,
    HealthModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
