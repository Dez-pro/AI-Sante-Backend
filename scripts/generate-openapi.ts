/* eslint-disable no-console */
/**
 * Génère le fichier OpenAPI complet à partir du backend NestJS.
 *
 * Usage : pnpm openapi:generate
 *
 * Produit :
 *   - docs/02-openapi.json   (JSON, format principal — consommable par openapi-typescript, orval, redoc...)
 *   - docs/02-openapi.yaml   (YAML, lisible humain)
 *
 * Source de vérité = code des controllers + DTO (décorateurs @ApiOperation, @ApiTags, class-validator).
 * Pas de fichier OpenAPI écrit à la main → impossible que doc et code divergent.
 */
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as yaml from 'js-yaml';

// IMPORTANT : on charge l'AppModule SANS bootstrap réseau pour générer la spec.
// On a aussi besoin de stuber MONGO_URI / JWT secrets pour que ConfigModule
// n'échoue pas. On le fait via .env normal.

import { AppModule } from '../src/app.module';

async function main() {
  // Charge .env manuellement (au cas où ts-node ne le ferait pas)
  loadEnvFile();

  console.log('🔧 Démarrage de l\'app NestJS en mode "spec only"...');
  // Bypass mongoose connection : on remplace par un URI factice si manquant
  if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = 'mongodb://localhost:27017/spec-only';
    process.env.MONGO_DB_NAME = 'spec-only';
  }
  if (!process.env.APP_URL) process.env.APP_URL = 'http://localhost:3000';
  if (!process.env.JWT_ACCESS_SECRET) {
    process.env.JWT_ACCESS_SECRET = 'a'.repeat(64);
  }
  if (!process.env.JWT_REFRESH_SECRET) {
    process.env.JWT_REFRESH_SECRET = 'b'.repeat(64);
  }

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn'],
  });

  console.log('📘 Construction du document OpenAPI...');
  const config = new DocumentBuilder()
    .setTitle('AI-Sante API')
    .setDescription(
      [
        'API REST du backend AI-Sante.',
        '',
        'Plateforme SaaS médicale d\'accompagnement, suivi patient multi-pathologie, rééducation assistée (texte + vidéo + VR), validation médecin, IA de soutien.',
        '',
        '## Authentification',
        'La plupart des routes exigent un JWT Bearer. Obtenu via `POST /auth/login` ou `POST /auth/verify-phone` après register.',
        '',
        '## Rôles',
        '- `patient` — utilisateur principal du service',
        '- `medecin` — prestataire de soins (statut `verified` requis pour les routes cliniques)',
        '- `admin` — admin d\'organisation (centre/ONG/hôpital)',
        '- `super_admin` — administration plateforme',
        '',
        '## Multi-tenant',
        'Chaque utilisateur appartient à une `Organization`. Le filtrage est automatique côté backend.',
        '',
        '## Internationalisation',
        'Header `Accept-Language: fr` ou `?lang=fr`. Réponses multilingues sur les champs catalogue `{ fr, en }`.',
        '',
        '## Codes d\'erreur stables',
        'Chaque réponse d\'erreur contient un champ `code` stable utilisable côté front pour la traduction des messages.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addServer('http://localhost:3000', 'Local dev')
    .addServer('https://api.ai-sante.example.com', 'Production')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT obtenu via /auth/login ou /auth/verify-phone',
      },
      'bearerAuth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey: string, methodKey: string) =>
      `${controllerKey.replace(/Controller$/, '')}_${methodKey}`,
  });

  // ─── Écriture sur disque ─────────────────────────────────
  const docsDir = path.resolve(process.cwd(), 'docs');
  if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });

  const jsonPath = path.join(docsDir, '02-openapi.json');
  const yamlPath = path.join(docsDir, '02-openapi.yaml');

  fs.writeFileSync(jsonPath, JSON.stringify(document, null, 2), 'utf-8');
  fs.writeFileSync(yamlPath, yaml.dump(document, { lineWidth: 120 }), 'utf-8');

  // Stats utiles
  const paths = Object.keys(document.paths ?? {});
  const operations = paths.reduce((sum, p) => {
    const ops = document.paths[p] ?? {};
    return sum + Object.keys(ops).filter((k) => k !== 'parameters').length;
  }, 0);
  const tags = (document.tags ?? []).map((t: any) => t.name);
  const schemas = Object.keys(document.components?.schemas ?? {});

  console.log('');
  console.log('✅ OpenAPI généré.');
  console.log(`   📄 ${jsonPath}`);
  console.log(`   📄 ${yamlPath}`);
  console.log('');
  console.log(`   Endpoints : ${operations} dans ${paths.length} chemins`);
  console.log(`   Tags     : ${tags.length} (${tags.slice(0, 10).join(', ')}${tags.length > 10 ? '...' : ''})`);
  console.log(`   Schémas  : ${schemas.length}`);
  console.log('');

  await app.close();
}

function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!(k in process.env)) process.env[k] = v;
  }
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
