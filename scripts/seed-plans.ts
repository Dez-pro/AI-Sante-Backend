/* eslint-disable no-console */
import * as fs from 'node:fs';
import * as path from 'node:path';
import mongoose from 'mongoose';

loadEnvFile();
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

const PLANS = [
  // ─── FREE (patient) ────────────────────────────────────
  {
    code: 'free',
    name: { fr: 'Gratuit', en: 'Free' },
    description: {
      fr:
        'Compte patient gratuit avec rééducation guidée, suivi des maladies et alertes de prudence générales.',
      en: 'Free patient account with guided rehab, disease tracking, and general safety alerts.',
    },
    priceMonthly: { XOF: 0, EUR: 0, USD: 0 },
    priceYearly: { XOF: 0, EUR: 0, USD: 0 },
    features: {
      messaging: false,
      vrAccess: false,
      coachAI: true, // récap hebdo + relances de base
      medicalNarrative: true, // reformulation IA disponible (limitée)
      advancedAnalytics: false,
      videoSubmissions: false,
      acceptPatients: false,
      multipleUsers: false,
    },
    limits: {
      maxRehabSessionsPerMonth: -1,
      maxAppointmentsPerMonth: 0, // pas d'accès médecin
      maxNarrativesPerMonth: 10,
      maxMessagesPerMonth: 0,
      maxPatientsPerDoctor: -1,
      maxDoctorsPerOrg: -1,
      historyDays: 30,
    },
    audience: 'patient',
    displayOrder: 0,
  },
  // ─── PREMIUM PATIENT ────────────────────────────────────
  {
    code: 'premium_patient',
    name: { fr: 'Premium Patient', en: 'Premium Patient' },
    description: {
      fr:
        'Suivi médecin, messagerie, rendez-vous, exercices VR et rapports avancés. Idéal pour un accompagnement structuré.',
      en:
        'Doctor follow-up, messaging, appointments, VR exercises and advanced reports.',
    },
    priceMonthly: { XOF: 5000, EUR: 9, USD: 10 },
    priceYearly: { XOF: 50000, EUR: 90, USD: 100 },
    features: {
      messaging: true,
      vrAccess: true,
      coachAI: true,
      medicalNarrative: true,
      advancedAnalytics: true,
      videoSubmissions: true,
      acceptPatients: false,
      multipleUsers: false,
    },
    limits: {
      maxRehabSessionsPerMonth: -1,
      maxAppointmentsPerMonth: 8,
      maxNarrativesPerMonth: 100,
      maxMessagesPerMonth: 200,
      maxPatientsPerDoctor: -1,
      maxDoctorsPerOrg: -1,
      historyDays: 365,
    },
    audience: 'patient',
    displayOrder: 1,
  },
  // ─── PRO MEDECIN ────────────────────────────────────────
  {
    code: 'pro_medecin',
    name: { fr: 'Pro Médecin', en: 'Pro Doctor' },
    description: {
      fr:
        'Pour les médecins indépendants : suivi de jusqu\'à 100 patients, messagerie, rendez-vous, validation de programmes.',
      en:
        'For independent doctors: track up to 100 patients, messaging, appointments, program validation.',
    },
    priceMonthly: { XOF: 15000, EUR: 25, USD: 28 },
    priceYearly: { XOF: 150000, EUR: 250, USD: 280 },
    features: {
      messaging: true,
      vrAccess: true,
      coachAI: true,
      medicalNarrative: true,
      advancedAnalytics: true,
      videoSubmissions: true,
      acceptPatients: true,
      multipleUsers: false,
    },
    limits: {
      maxRehabSessionsPerMonth: -1,
      maxAppointmentsPerMonth: -1,
      maxNarrativesPerMonth: -1,
      maxMessagesPerMonth: -1,
      maxPatientsPerDoctor: 100,
      maxDoctorsPerOrg: 1,
      historyDays: 730,
    },
    audience: 'doctor',
    displayOrder: 2,
  },
  // ─── CENTRE / ONG / HÔPITAL ─────────────────────────────
  {
    code: 'centre',
    name: { fr: 'Centre / Structure', en: 'Center / Organization' },
    description: {
      fr:
        'Pour les cliniques, ONG et hôpitaux : équipe de médecins illimitée, supervision globale, statistiques avancées.',
      en:
        'For clinics, NGOs and hospitals: unlimited doctor team, global supervision, advanced stats.',
    },
    priceMonthly: { XOF: 50000, EUR: 80, USD: 90 },
    priceYearly: { XOF: 500000, EUR: 800, USD: 900 },
    features: {
      messaging: true,
      vrAccess: true,
      coachAI: true,
      medicalNarrative: true,
      advancedAnalytics: true,
      videoSubmissions: true,
      acceptPatients: true,
      multipleUsers: true,
    },
    limits: {
      maxRehabSessionsPerMonth: -1,
      maxAppointmentsPerMonth: -1,
      maxNarrativesPerMonth: -1,
      maxMessagesPerMonth: -1,
      maxPatientsPerDoctor: -1,
      maxDoctorsPerOrg: -1,
      historyDays: -1,
    },
    audience: 'organization',
    displayOrder: 3,
  },
];

async function main() {
  if (!process.env.MONGO_URI || !process.env.MONGO_DB_NAME) {
    console.error('❌ MONGO_URI et MONGO_DB_NAME requis dans .env');
    process.exit(1);
  }
  console.log('🔗 Connexion à MongoDB...');
  await mongoose.connect(process.env.MONGO_URI, {
    dbName: process.env.MONGO_DB_NAME,
  });
  const db = mongoose.connection.db;
  if (!db) throw new Error('DB unavailable');

  console.log(`\n💼 Seed de ${PLANS.length} plans...`);
  for (const p of PLANS) {
    await db.collection('plans').findOneAndUpdate(
      { code: p.code },
      {
        $set: {
          ...p,
          isActive: true,
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true, returnDocument: 'after' },
    );
    console.log(
      `  ✓ ${p.code.padEnd(20)} — ${p.name.fr} (audience: ${p.audience})`,
    );
  }
  console.log('\n✅ Plans prêts.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
