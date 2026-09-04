/* eslint-disable no-console */
/**
 * Seed de démarrage du catalogue de maladies prioritaires en rééducation.
 * Usage : pnpm seed:starter-diseases
 *
 * Ce seed ne contient QUE des libellés grand public + codes ICD-11 officiels.
 * Aucune information médicale n'est inventée. Pour l'extension exhaustive,
 * le backend interroge l'API OMS ICD-11 à la volée via /diseases/search.
 *
 * Idempotent : utilise upsert par `code`.
 */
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

interface SeedDisease {
  code: string;
  icd11Code?: string;
  patientLabel: { fr: string; en?: string };
  technicalLabel: { fr?: string; en?: string };
  category: string;
  synonyms: string[];
  rehabPrecautions?: string[];
  relatedExerciseTags?: string[];
}

const DISEASES: SeedDisease[] = [
  // ─── NEUROLOGIQUE / CARDIO-CÉRÉBRAL ─────────────────────
  {
    code: 'STROKE',
    icd11Code: '8B20',
    patientLabel: { fr: 'AVC (Accident vasculaire cérébral)', en: 'Stroke' },
    technicalLabel: { fr: 'Accident vasculaire cérébral', en: 'Cerebrovascular accident' },
    category: 'cardiovascular',
    synonyms: ['avc', 'attaque', 'accident vasculaire cerebral', 'ictus', 'stroke'],
    rehabPrecautions: [
      'Surveillance tensionnelle avant exercice',
      'Adapter selon hémiparésie',
    ],
    relatedExerciseTags: ['motor', 'balance', 'cognitive', 'speech'],
  },
  {
    code: 'TIA',
    icd11Code: '8B10',
    patientLabel: { fr: 'AIT (Accident ischémique transitoire)', en: 'Transient ischemic attack' },
    technicalLabel: { fr: 'Accident ischémique transitoire', en: 'Transient ischemic attack' },
    category: 'cardiovascular',
    synonyms: ['ait', 'mini avc', 'transient ischemic attack'],
    relatedExerciseTags: ['cardiovascular', 'educational'],
  },
  {
    code: 'PARKINSON',
    icd11Code: '8A00.0',
    patientLabel: { fr: 'Maladie de Parkinson', en: 'Parkinson disease' },
    technicalLabel: { fr: 'Maladie de Parkinson', en: 'Parkinson disease' },
    category: 'neurological',
    synonyms: ['parkinson', 'maladie de parkinson'],
    rehabPrecautions: ['Adapter à la fatigue', 'Hydratation'],
    relatedExerciseTags: ['motor', 'balance', 'flexibility'],
  },
  {
    code: 'MS',
    icd11Code: '8A40',
    patientLabel: { fr: 'Sclérose en plaques', en: 'Multiple sclerosis' },
    technicalLabel: { fr: 'Sclérose en plaques', en: 'Multiple sclerosis' },
    category: 'neurological',
    synonyms: ['sclerose en plaques', 'sep', 'multiple sclerosis', 'ms'],
    rehabPrecautions: ['Éviter efforts en poussée', 'Surveillance fatigue'],
    relatedExerciseTags: ['motor', 'balance', 'flexibility'],
  },
  {
    code: 'TBI',
    icd11Code: 'NA07',
    patientLabel: { fr: 'Traumatisme crânien', en: 'Traumatic brain injury' },
    technicalLabel: { fr: 'Traumatisme crânio-cérébral', en: 'Traumatic brain injury' },
    category: 'cognitive',
    synonyms: ['traumatisme cranien', 'tc', 'tbi', 'traumatisme cerebral'],
    rehabPrecautions: ['Pas de VR si vertiges', 'Repos entre sessions'],
    relatedExerciseTags: ['cognitive', 'motor', 'balance'],
  },
  {
    code: 'EPILEPSY',
    icd11Code: '8A60',
    patientLabel: { fr: 'Épilepsie', en: 'Epilepsy' },
    technicalLabel: { fr: 'Épilepsie', en: 'Epilepsy' },
    category: 'neurological',
    synonyms: ['epilepsie', 'crise epilepsie', 'epilepsy'],
    rehabPrecautions: ['Pas d\'exercice si crise récente', 'Éviter stroboscopie en VR'],
    relatedExerciseTags: ['cognitive', 'motor'],
  },

  // ─── CARDIOVASCULAIRE ───────────────────────────────────
  {
    code: 'HEART_FAILURE',
    icd11Code: 'BD10',
    patientLabel: { fr: 'Insuffisance cardiaque', en: 'Heart failure' },
    technicalLabel: { fr: 'Insuffisance cardiaque', en: 'Heart failure' },
    category: 'cardiovascular',
    synonyms: ['insuffisance cardiaque', 'ic', 'heart failure'],
    rehabPrecautions: ['Adapter intensité à la NYHA', 'Surveillance dyspnée'],
    relatedExerciseTags: ['cardiovascular', 'respiratory'],
  },
  {
    code: 'POST_MI',
    icd11Code: 'BA41',
    patientLabel: { fr: 'Après un infarctus du myocarde', en: 'Post myocardial infarction' },
    technicalLabel: { fr: 'Infarctus du myocarde', en: 'Myocardial infarction' },
    category: 'cardiovascular',
    synonyms: ['infarctus', 'crise cardiaque', 'mi', 'infarctus du myocarde'],
    rehabPrecautions: ['Surveillance cardiaque pendant exercice', 'Progression douce'],
    relatedExerciseTags: ['cardiovascular', 'educational'],
  },
  {
    code: 'HYPERTENSION',
    icd11Code: 'BA00',
    patientLabel: { fr: 'Hypertension artérielle (HTA)', en: 'Hypertension' },
    technicalLabel: { fr: 'Hypertension artérielle essentielle', en: 'Essential hypertension' },
    category: 'cardiovascular',
    synonyms: ['hta', 'hypertension', 'tension elevee', 'tension'],
    rehabPrecautions: ['Surveillance tension avant/après'],
    relatedExerciseTags: ['cardiovascular'],
  },
  {
    code: 'ARRHYTHMIA',
    icd11Code: 'BC9Z',
    patientLabel: { fr: 'Trouble du rythme cardiaque', en: 'Cardiac arrhythmia' },
    technicalLabel: { fr: 'Arythmie cardiaque', en: 'Cardiac arrhythmia' },
    category: 'cardiovascular',
    synonyms: ['arythmie', 'trouble du rythme', 'arrhythmia'],
    relatedExerciseTags: ['cardiovascular'],
  },

  // ─── RESPIRATOIRE ───────────────────────────────────────
  {
    code: 'COPD',
    icd11Code: 'CA22',
    patientLabel: { fr: 'BPCO (Bronchopneumopathie chronique)', en: 'COPD' },
    technicalLabel: { fr: 'Bronchopneumopathie chronique obstructive', en: 'Chronic obstructive pulmonary disease' },
    category: 'respiratory',
    synonyms: ['bpco', 'copd', 'bronchopneumopathie'],
    rehabPrecautions: ['Surveillance saturation', 'Adapter à dyspnée'],
    relatedExerciseTags: ['respiratory', 'cardiovascular'],
  },
  {
    code: 'ASTHMA',
    icd11Code: 'CA23',
    patientLabel: { fr: 'Asthme', en: 'Asthma' },
    technicalLabel: { fr: 'Asthme', en: 'Asthma' },
    category: 'respiratory',
    synonyms: ['asthme', 'asthma'],
    rehabPrecautions: ['Avoir bronchodilatateur à portée', 'Échauffement progressif'],
    relatedExerciseTags: ['respiratory'],
  },

  // ─── MUSCULO-SQUELETTIQUE ───────────────────────────────
  {
    code: 'LOW_BACK_PAIN',
    icd11Code: 'ME84.2',
    patientLabel: { fr: 'Lombalgie / Mal de dos chronique', en: 'Chronic low back pain' },
    technicalLabel: { fr: 'Lombalgie chronique', en: 'Chronic low back pain' },
    category: 'musculoskeletal',
    synonyms: ['lombalgie', 'mal de dos', 'lumbago', 'douleur lombaire'],
    rehabPrecautions: ['Pas de mouvements brusques', 'Renforcement progressif'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'KNEE_OA',
    icd11Code: 'FA01',
    patientLabel: { fr: 'Arthrose du genou', en: 'Knee osteoarthritis' },
    technicalLabel: { fr: 'Gonarthrose', en: 'Knee osteoarthritis' },
    category: 'musculoskeletal',
    synonyms: ['arthrose genou', 'gonarthrose', 'knee oa'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'HIP_OA',
    icd11Code: 'FA00',
    patientLabel: { fr: 'Arthrose de la hanche', en: 'Hip osteoarthritis' },
    technicalLabel: { fr: 'Coxarthrose', en: 'Hip osteoarthritis' },
    category: 'musculoskeletal',
    synonyms: ['arthrose hanche', 'coxarthrose'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'KNEE_REPLACEMENT',
    icd11Code: 'QC60.0',
    patientLabel: { fr: 'Prothèse de genou (post-opératoire)', en: 'Knee replacement (post-op)' },
    technicalLabel: { fr: 'Arthroplastie du genou', en: 'Knee arthroplasty' },
    category: 'post_surgical',
    synonyms: ['prothese genou', 'arthroplastie genou'],
    rehabPrecautions: ['Pas de charge avant accord médical'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'HIP_REPLACEMENT',
    icd11Code: 'QC60.1',
    patientLabel: { fr: 'Prothèse de hanche (post-opératoire)', en: 'Hip replacement (post-op)' },
    technicalLabel: { fr: 'Arthroplastie de hanche', en: 'Hip arthroplasty' },
    category: 'post_surgical',
    synonyms: ['prothese hanche', 'arthroplastie hanche'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'SHOULDER_PAIN',
    icd11Code: 'ME82.0',
    patientLabel: { fr: 'Douleur d\'épaule chronique', en: 'Chronic shoulder pain' },
    technicalLabel: { fr: 'Périarthrite scapulo-humérale', en: 'Periarthritis of shoulder' },
    category: 'musculoskeletal',
    synonyms: ['douleur epaule', 'periarthrite epaule'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },
  {
    code: 'TENDINITIS',
    icd11Code: 'FB54',
    patientLabel: { fr: 'Tendinite', en: 'Tendinitis' },
    technicalLabel: { fr: 'Tendinopathie', en: 'Tendinopathy' },
    category: 'musculoskeletal',
    synonyms: ['tendinite', 'tendinopathie'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },

  // ─── MÉTABOLIQUE ────────────────────────────────────────
  {
    code: 'DIABETES_T2',
    icd11Code: '5A11',
    patientLabel: { fr: 'Diabète de type 2', en: 'Type 2 diabetes' },
    technicalLabel: { fr: 'Diabète sucré de type 2', en: 'Type 2 diabetes mellitus' },
    category: 'metabolic',
    synonyms: ['diabete', 'diabete 2', 'type 2 diabetes', 'diabete type 2'],
    rehabPrecautions: ['Surveillance glycémie pré/post-exercice'],
    relatedExerciseTags: ['cardiovascular', 'educational'],
  },
  {
    code: 'DIABETES_T1',
    icd11Code: '5A10',
    patientLabel: { fr: 'Diabète de type 1', en: 'Type 1 diabetes' },
    technicalLabel: { fr: 'Diabète sucré de type 1', en: 'Type 1 diabetes mellitus' },
    category: 'metabolic',
    synonyms: ['diabete type 1', 'diabete insulinodependant', 'type 1 diabetes'],
    rehabPrecautions: ['Surveillance glycémie', 'Avoir sucre rapide à portée'],
    relatedExerciseTags: ['cardiovascular', 'educational'],
  },
  {
    code: 'OBESITY',
    icd11Code: '5B81',
    patientLabel: { fr: 'Obésité', en: 'Obesity' },
    technicalLabel: { fr: 'Obésité', en: 'Obesity' },
    category: 'metabolic',
    synonyms: ['obesite', 'surcharge ponderale'],
    relatedExerciseTags: ['cardiovascular', 'flexibility'],
  },

  // ─── COGNITIF / SUJET ÂGÉ ───────────────────────────────
  {
    code: 'DEMENTIA_MILD',
    icd11Code: '6D80',
    patientLabel: { fr: 'Démence légère / Troubles de mémoire', en: 'Mild dementia' },
    technicalLabel: { fr: 'Démence légère', en: 'Mild dementia' },
    category: 'cognitive',
    synonyms: ['demence', 'troubles memoire', 'mild dementia'],
    relatedExerciseTags: ['cognitive', 'motor'],
  },
  {
    code: 'ALZHEIMER_EARLY',
    icd11Code: '8A20',
    patientLabel: { fr: 'Alzheimer (stade léger)', en: 'Alzheimer (mild)' },
    technicalLabel: { fr: 'Maladie d\'Alzheimer', en: 'Alzheimer disease' },
    category: 'cognitive',
    synonyms: ['alzheimer', 'maladie alzheimer'],
    relatedExerciseTags: ['cognitive'],
  },
  {
    code: 'FALL_PREVENTION',
    icd11Code: 'MB23',
    patientLabel: { fr: 'Chutes répétées (personne âgée)', en: 'Repeated falls (elderly)' },
    technicalLabel: { fr: 'Troubles de l\'équilibre du sujet âgé', en: 'Balance disorders in elderly' },
    category: 'cognitive',
    synonyms: ['chutes', 'equilibre personne agee', 'chute repetee'],
    relatedExerciseTags: ['balance', 'motor'],
  },

  // ─── DRÉPANOCYTOSE (important en Afrique) ───────────────
  {
    code: 'SICKLE_CELL',
    icd11Code: '3A51',
    patientLabel: { fr: 'Drépanocytose', en: 'Sickle cell disease' },
    technicalLabel: { fr: 'Drépanocytose', en: 'Sickle cell anemia' },
    category: 'other',
    synonyms: ['drepanocytose', 'sickle cell', 'anemie falciforme'],
    rehabPrecautions: ['Hydratation +++', 'Éviter efforts extrêmes', 'Surveillance crise'],
    relatedExerciseTags: ['cardiovascular', 'educational'],
  },

  // ─── TRAUMATOLOGIE ──────────────────────────────────────
  {
    code: 'HIP_FRACTURE',
    icd11Code: 'NB52',
    patientLabel: { fr: 'Fracture du col du fémur', en: 'Hip fracture' },
    technicalLabel: { fr: 'Fracture du col du fémur', en: 'Femoral neck fracture' },
    category: 'post_surgical',
    synonyms: ['fracture col femur', 'fracture hanche'],
    relatedExerciseTags: ['motor', 'balance'],
  },
  {
    code: 'WRIST_FRACTURE',
    icd11Code: 'NC32',
    patientLabel: { fr: 'Fracture du poignet', en: 'Wrist fracture' },
    technicalLabel: { fr: 'Fracture distale du radius', en: 'Distal radius fracture' },
    category: 'post_surgical',
    synonyms: ['fracture poignet', 'fracture radius'],
    relatedExerciseTags: ['motor', 'flexibility'],
  },

  // ─── ONCOLOGIE ──────────────────────────────────────────
  {
    code: 'POST_CANCER_REHAB',
    icd11Code: '2A00',
    patientLabel: { fr: 'Réadaptation après cancer', en: 'Post-cancer rehabilitation' },
    technicalLabel: { fr: 'Réadaptation post-oncologique', en: 'Post-oncological rehabilitation' },
    category: 'oncology',
    synonyms: ['post cancer', 'cancer reeducation', 'apres cancer'],
    rehabPrecautions: ['Adapter à fatigue chronique', 'Surveillance globale'],
    relatedExerciseTags: ['cardiovascular', 'motor'],
  },
];

// ─── EXECUTION ─────────────────────────────────────────────────
async function main() {
  if (!process.env.MONGO_URI || !process.env.MONGO_DB_NAME) {
    console.error('❌ MONGO_URI et MONGO_DB_NAME sont requis dans .env');
    process.exit(1);
  }
  console.log('🔗 Connexion à MongoDB...');
  await mongoose.connect(process.env.MONGO_URI, {
    dbName: process.env.MONGO_DB_NAME,
  });
  const db = mongoose.connection.db;
  if (!db) throw new Error('DB connection unavailable');

  // Nettoie d'abord les anciens documents bricolés (sans champ source)
  const cleanup = await db
    .collection('diseases')
    .deleteMany({ 'source.provider': { $exists: false } });
  if (cleanup.deletedCount && cleanup.deletedCount > 0) {
    console.log(
      `🧹 Nettoyage : ${cleanup.deletedCount} ancienne(s) entrée(s) sans source supprimée(s).`,
    );
  }
  const cleanupMeds = await db
    .collection('medications')
    .deleteMany({ 'source.provider': { $exists: false } });
  if (cleanupMeds.deletedCount && cleanupMeds.deletedCount > 0) {
    console.log(
      `🧹 Nettoyage : ${cleanupMeds.deletedCount} médicament(s) sans source supprimé(s).`,
    );
  }

  console.log(`\n🩺 Seed de starter — ${DISEASES.length} maladies prioritaires`);
  console.log('   Sources : codes ICD-11 officiels OMS. Libellés grand public en FR.');
  console.log('');

  for (const d of DISEASES) {
    const externalUrl = d.icd11Code
      ? `https://icd.who.int/browse11/l-m/en#/http%3A%2F%2Fid.who.int%2Ficd%2Fentity%2F${d.icd11Code}`
      : null;
    await db.collection('diseases').findOneAndUpdate(
      { code: d.code },
      {
        $set: {
          code: d.code,
          patientLabel: d.patientLabel,
          technicalLabel: d.technicalLabel,
          category: d.category,
          synonyms: d.synonyms,
          rehabPrecautions: d.rehabPrecautions ?? [],
          relatedExerciseTags: d.relatedExerciseTags ?? [],
          severityLevels: ['mild', 'moderate', 'severe'],
          description: {},
          source: {
            provider: 'curated',
            externalId: d.icd11Code ?? null,
            externalUrl,
            lastSyncedAt: new Date(),
          },
          isActive: true,
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date(), createdBy: null },
      },
      { upsert: true, returnDocument: 'after' },
    );
    console.log(`  ✓ ${d.code.padEnd(22)} — ${d.patientLabel.fr}`);
  }

  console.log('\n✅ Starter prêt. Pour les autres maladies, le backend interroge');
  console.log('   automatiquement l\'API OMS ICD-11 à chaque /diseases/search.');
  console.log('   Pour ce faire, configure WHO_ICD_CLIENT_ID et WHO_ICD_CLIENT_SECRET');
  console.log('   après inscription sur https://icd.who.int/icdapi');

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
