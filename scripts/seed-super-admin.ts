/* eslint-disable no-console */
/**
 * Script de bootstrap du compte super_admin.
 * Usage : pnpm seed:super-admin
 *
 * Lit les credentials depuis .env :
 *   SUPER_ADMIN_FIRST_NAME, SUPER_ADMIN_LAST_NAME,
 *   SUPER_ADMIN_PHONE_E164, SUPER_ADMIN_EMAIL,
 *   SUPER_ADMIN_PASSWORD
 *
 * Sécurités :
 *   - Refuse si un super_admin existe déjà
 *   - bcrypt cost 12
 *   - 2FA TOTP activé d'office (affiche QR code)
 *   - mustChangePassword=true forcé au premier login
 *   - Crée une organisation type='platform' réservée
 *   - AuditLog 'super_admin.bootstrap' enregistré
 */
import * as bcrypt from 'bcrypt';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { authenticator } from 'otplib';
import * as qrcode from 'qrcode';
import mongoose from 'mongoose';

// Charge .env manuellement (parser minimaliste, indépendant de la lib `dotenv`).
loadEnvFile();
function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

interface RequiredEnv {
  MONGO_URI: string;
  MONGO_DB_NAME: string;
  SUPER_ADMIN_FIRST_NAME: string;
  SUPER_ADMIN_LAST_NAME: string;
  SUPER_ADMIN_PHONE_E164: string;
  SUPER_ADMIN_EMAIL: string;
  SUPER_ADMIN_PASSWORD: string;
  BCRYPT_COST?: string;
}

function loadEnv(): RequiredEnv {
  const required: (keyof RequiredEnv)[] = [
    'MONGO_URI',
    'MONGO_DB_NAME',
    'SUPER_ADMIN_FIRST_NAME',
    'SUPER_ADMIN_LAST_NAME',
    'SUPER_ADMIN_PHONE_E164',
    'SUPER_ADMIN_EMAIL',
    'SUPER_ADMIN_PASSWORD',
  ];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error('❌ Variables d\'environnement manquantes :', missing.join(', '));
    console.error('   Renseignez-les dans le fichier .env avant de relancer.');
    process.exit(1);
  }
  return process.env as unknown as RequiredEnv;
}

function validatePassword(pw: string): void {
  const strong =
    pw.length >= 12 &&
    /[a-z]/.test(pw) &&
    /[A-Z]/.test(pw) &&
    /[0-9]/.test(pw) &&
    /[^a-zA-Z0-9]/.test(pw);
  if (!strong) {
    console.error(
      '❌ Mot de passe trop faible. Minimum : 12 chars, 1 maj, 1 min, 1 chiffre, 1 spécial.',
    );
    process.exit(1);
  }
}

async function main() {
  const env = loadEnv();
  validatePassword(env.SUPER_ADMIN_PASSWORD);

  console.log('🔗 Connexion à MongoDB...');
  await mongoose.connect(env.MONGO_URI, { dbName: env.MONGO_DB_NAME });
  const db = mongoose.connection.db;
  if (!db) {
    console.error('❌ Connexion DB non disponible.');
    process.exit(1);
  }

  console.log('🔍 Vérification : un super_admin existe-t-il déjà ?');
  const existing = await db.collection('users').findOne({ role: 'super_admin' });
  if (existing) {
    console.error(
      '❌ Un super_admin existe déjà (id=' +
        existing._id +
        '). Refus de créer un doublon.',
    );
    console.error(
      '   Si vous souhaitez en créer un autre, faites-le via l\'interface ' +
        'authentifiée d\'un super_admin existant (V2), ou supprimez manuellement le compte (à vos risques).',
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  const bcryptCost = parseInt(env.BCRYPT_COST ?? '12', 10);
  console.log(`🔐 Hash du mot de passe (bcrypt cost=${bcryptCost})...`);
  const passwordHash = await bcrypt.hash(env.SUPER_ADMIN_PASSWORD, bcryptCost);

  console.log('🔑 Génération du secret TOTP pour 2FA...');
  const totpSecret = authenticator.generateSecret();

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      console.log('🏢 Création de l\'organisation "platform"...');
      const orgResult = await db.collection('organizations').insertOne(
        {
          type: 'platform',
          name: 'AI-Sante Platform',
          country: 'XX',
          city: '-',
          ownerId: null, // mis à jour juste après
          adminIds: [],
          plan: 'centre',
          isActive: true,
          settings: { defaultLanguage: 'fr', timezone: 'UTC' },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { session },
      );
      const platformOrgId = orgResult.insertedId;

      console.log('👤 Création du compte super_admin...');
      const userResult = await db.collection('users').insertOne(
        {
          organizationId: platformOrgId,
          firstName: env.SUPER_ADMIN_FIRST_NAME,
          lastName: env.SUPER_ADMIN_LAST_NAME,
          phoneE164: env.SUPER_ADMIN_PHONE_E164,
          email: env.SUPER_ADMIN_EMAIL,
          passwordHash,
          role: 'super_admin',
          status: 'active',
          preferredLanguage: 'fr',
          phoneVerifiedAt: new Date(),
          emailVerifiedAt: new Date(),
          twoFactorEnabled: true,
          twoFactorSecret: totpSecret, // À chiffrer via CSFLE en prod
          mustChangePassword: true,
          country: 'XX',
          city: '-',
          phoneCountryCode: env.SUPER_ADMIN_PHONE_E164.slice(0, 4),
          phone: env.SUPER_ADMIN_PHONE_E164.slice(4),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { session },
      );
      const superAdminUserId = userResult.insertedId;

      // Liaison org.ownerId
      await db.collection('organizations').updateOne(
        { _id: platformOrgId },
        { $set: { ownerId: superAdminUserId } },
        { session },
      );

      // Audit log
      await db.collection('auditLogs').insertOne(
        {
          actorId: superAdminUserId,
          actorRole: 'super_admin',
          organizationId: platformOrgId,
          action: 'super_admin.bootstrap',
          targetType: 'user',
          targetId: superAdminUserId,
          payload: { method: 'seed-script' },
          ipAddress: 'localhost',
          userAgent: 'seed-super-admin.ts',
          createdAt: new Date(),
        },
        { session },
      );

      console.log('\n' + '═'.repeat(70));
      console.log('✅ Super admin créé avec succès.');
      console.log('═'.repeat(70));
      console.log(`   userId        : ${superAdminUserId}`);
      console.log(`   organizationId: ${platformOrgId}`);
      console.log(`   email         : ${env.SUPER_ADMIN_EMAIL}`);
      console.log(`   phone         : ${env.SUPER_ADMIN_PHONE_E164}`);
    });
  } finally {
    await session.endSession();
  }

  // Affichage QR code TOTP
  console.log('\n📱 Configuration 2FA TOTP (Google Authenticator / Authy) :');
  const otpAuthUrl = authenticator.keyuri(
    env.SUPER_ADMIN_EMAIL,
    'AI-Sante',
    totpSecret,
  );
  const qrAscii = await qrcode.toString(otpAuthUrl, { type: 'terminal', small: true });
  console.log(qrAscii);
  console.log(`   Secret manuel : ${totpSecret}`);
  console.log(`   URL          : ${otpAuthUrl}`);
  console.log('\n⚠️  IMPORTANT :');
  console.log('   1. Scannez le QR avec Google Authenticator (ou Authy, 1Password, etc.)');
  console.log('   2. Conservez le secret manuel dans un coffre-fort en backup.');
  console.log('   3. Au premier login, vous devrez CHANGER le mot de passe.');
  console.log('   4. Le mot de passe actuel est désormais inscrit en clair dans votre');
  console.log('      fichier .env — supprimez la ligne SUPER_ADMIN_PASSWORD immédiatement.');
  console.log('═'.repeat(70));

  await mongoose.disconnect();
  console.log('\n👋 Déconnecté. Bonne route.');
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
