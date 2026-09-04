/* eslint-disable no-console */
/**
 * Seed des exercices de démarrage liés aux maladies prioritaires.
 * Usage : pnpm seed:starter-exercises
 *
 * Dépend du seed des maladies (pnpm seed:starter-diseases doit avoir tourné).
 * Idempotent : upsert par `code`.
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

interface SeedExercise {
  code: string;
  diseaseCodes: string[]; // codes de maladies liées
  title: { fr: string; en?: string };
  description: { fr: string; en?: string };
  exerciseTags: string[];
  category:
    | 'motor'
    | 'cognitive'
    | 'respiratory'
    | 'balance'
    | 'flexibility'
    | 'cardiovascular'
    | 'educational'
    | 'speech';
  mediaType: 'text' | 'image' | 'video' | 'animation' | 'vr';
  durationSeconds: number;
  intensity: 'low' | 'medium' | 'high';
  level: 'beginner' | 'intermediate' | 'advanced';
  instructions: { fr: string[]; en?: string[] };
  safetyTags?: string[];
  isVrEnabled?: boolean;
  vrConfig?: {
    devices?: string[];
    minDurationSeconds?: number;
    maxDurationSeconds?: number;
    hasIntenseMovements?: boolean;
    hasStrobeEffects?: boolean;
  };
}

const EXERCISES: SeedExercise[] = [
  // ─── AVC ─────────────────────────────────────────────────
  {
    code: 'STROKE_HAND_GRIP',
    diseaseCodes: ['STROKE'],
    title: { fr: 'Renforcement de la main (préhension)' },
    description: { fr: 'Exercice de préhension pour la main affectée après un AVC.' },
    category: 'motor',
    exerciseTags: ['motor'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Assis confortablement, dos droit',
        'Avec une balle souple, serrez doucement pendant 3 secondes',
        'Relâchez pendant 3 secondes',
        'Répétez 10 fois, puis changez de main',
        'Faites 3 séries au total',
      ],
    },
    safetyTags: [],
  },
  {
    code: 'STROKE_SHOULDER_FLEX',
    diseaseCodes: ['STROKE'],
    title: { fr: 'Mobilisation de l\'épaule' },
    description: { fr: 'Réveil articulaire de l\'épaule après hémiparésie.' },
    category: 'motor',
    exerciseTags: ['motor', 'flexibility'],
    mediaType: 'text',
    durationSeconds: 360,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Debout ou assis, bras le long du corps',
        'Levez doucement le bras affecté vers l\'avant jusqu\'à hauteur d\'épaule',
        'Redescendez lentement',
        'Répétez 8 fois sans forcer',
      ],
    },
  },

  // ─── PARKINSON ───────────────────────────────────────────
  {
    code: 'PARKINSON_BIG_STEPS',
    diseaseCodes: ['PARKINSON'],
    title: { fr: 'Marche à grandes enjambées' },
    description: { fr: 'Lutter contre la marche à petits pas typique du Parkinson.' },
    category: 'motor',
    exerciseTags: ['motor', 'balance'],
    mediaType: 'text',
    durationSeconds: 600,
    intensity: 'medium',
    level: 'beginner',
    instructions: {
      fr: [
        'Choisissez un couloir dégagé d\'au moins 5 mètres',
        'Marchez en exagérant volontairement la taille de chaque pas',
        'Comptez à voix haute "grand pas, grand pas"',
        'Tournez et faites le trajet inverse, 5 allers-retours',
      ],
    },
    safetyTags: ['requires_balance'],
  },
  {
    code: 'PARKINSON_VOICE',
    diseaseCodes: ['PARKINSON'],
    title: { fr: 'Exercice vocal (renforcer la voix)' },
    description: { fr: 'Maintenir l\'intensité vocale, souvent diminuée dans Parkinson.' },
    category: 'speech',
    exerciseTags: ['speech', 'cognitive'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Inspirez profondément par le nez',
        'Prononcez "AAAAH" le plus longtemps possible et fort',
        'Reposez-vous 10 secondes',
        'Répétez 10 fois',
      ],
    },
  },

  // ─── PROTHÈSE GENOU ──────────────────────────────────────
  {
    code: 'KNEE_QUAD_SETS',
    diseaseCodes: ['KNEE_REPLACEMENT', 'KNEE_OA'],
    title: { fr: 'Contraction du quadriceps (quad sets)' },
    description: { fr: 'Renforcement isométrique du quadriceps post-opératoire.' },
    category: 'motor',
    exerciseTags: ['motor', 'flexibility'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Allongé sur le dos, jambe opérée tendue',
        'Pressez fortement le genou contre le sol en contractant la cuisse',
        'Maintenez 5 secondes, relâchez 5 secondes',
        'Répétez 15 fois, 3 séries',
      ],
    },
  },
  {
    code: 'KNEE_HEEL_SLIDES',
    diseaseCodes: ['KNEE_REPLACEMENT'],
    title: { fr: 'Glissement du talon (heel slides)' },
    description: { fr: 'Récupération de la flexion du genou opéré.' },
    category: 'flexibility',
    exerciseTags: ['motor', 'flexibility'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Allongé sur le dos, jambe tendue',
        'Glissez le talon vers les fesses en pliant le genou',
        'Maintenez 3 secondes, redescendez doucement',
        '10 répétitions par jambe',
      ],
    },
  },

  // ─── LOMBALGIE ───────────────────────────────────────────
  {
    code: 'BACK_BRIDGE',
    diseaseCodes: ['LOW_BACK_PAIN'],
    title: { fr: 'Pont (bridge) — renforcement lombaire' },
    description: { fr: 'Renforce les muscles para-vertébraux et les fessiers.' },
    category: 'motor',
    exerciseTags: ['motor', 'flexibility'],
    mediaType: 'text',
    durationSeconds: 240,
    intensity: 'medium',
    level: 'beginner',
    instructions: {
      fr: [
        'Allongé sur le dos, genoux pliés, pieds à plat au sol',
        'Soulevez le bassin pour aligner épaules, hanches, genoux',
        'Maintenez 3 secondes en contractant les fessiers',
        'Redescendez doucement',
        '12 répétitions, 3 séries',
      ],
    },
    safetyTags: [],
  },
  {
    code: 'BACK_CAT_COW',
    diseaseCodes: ['LOW_BACK_PAIN'],
    title: { fr: 'Étirement chat / vache' },
    description: { fr: 'Mobilité de la colonne vertébrale et soulagement lombaire.' },
    category: 'flexibility',
    exerciseTags: ['flexibility'],
    mediaType: 'text',
    durationSeconds: 240,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'À quatre pattes, mains sous les épaules',
        'Inspirez et creusez le dos en regardant vers l\'avant (vache)',
        'Expirez et arrondissez le dos en rentrant le menton (chat)',
        'Alternez doucement 10 fois',
      ],
    },
  },

  // ─── DIABÈTE ─────────────────────────────────────────────
  {
    code: 'DIABETES_BRISK_WALK',
    diseaseCodes: ['DIABETES_T1', 'DIABETES_T2', 'OBESITY'],
    title: { fr: 'Marche rapide 20 minutes' },
    description: { fr: 'Améliore la sensibilité à l\'insuline et la glycémie.' },
    category: 'cardiovascular',
    exerciseTags: ['cardiovascular'],
    mediaType: 'text',
    durationSeconds: 1200,
    intensity: 'medium',
    level: 'beginner',
    instructions: {
      fr: [
        'Vérifiez votre glycémie avant de commencer',
        'Marchez d\'un pas rapide mais sans courir',
        'Vous devez pouvoir parler mais pas chanter',
        'Hydratez-vous toutes les 10 minutes',
        'Arrêtez si vertiges ou malaise',
      ],
    },
    safetyTags: ['cardio_intense'],
  },

  // ─── BPCO ────────────────────────────────────────────────
  {
    code: 'COPD_PURSED_LIP',
    diseaseCodes: ['COPD'],
    title: { fr: 'Respiration lèvres pincées' },
    description: { fr: 'Technique pour améliorer l\'efficacité respiratoire.' },
    category: 'respiratory',
    exerciseTags: ['respiratory'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Assis confortablement',
        'Inspirez doucement par le nez (2 secondes)',
        'Pincez les lèvres comme pour souffler une bougie',
        'Expirez lentement (4-6 secondes)',
        'Répétez 10 fois, 3 séries',
      ],
    },
  },

  // ─── ÉQUILIBRE / CHUTES PERSONNES ÂGÉES ─────────────────
  {
    code: 'FALL_SINGLE_LEG',
    diseaseCodes: ['FALL_PREVENTION', 'PARKINSON'],
    title: { fr: 'Équilibre sur une jambe' },
    description: { fr: 'Travail de l\'équilibre statique pour prévenir les chutes.' },
    category: 'balance',
    exerciseTags: ['balance'],
    mediaType: 'text',
    durationSeconds: 240,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Tenez-vous près d\'un mur ou d\'une chaise (sécurité)',
        'Soulevez un pied de 10cm du sol',
        'Tenez 10 secondes, reposez',
        'Changez de jambe',
        '5 fois par jambe',
      ],
    },
    safetyTags: ['requires_balance'],
  },

  // ─── COGNITIF (Alzheimer / démence) ─────────────────────
  {
    code: 'COG_MEMORY_LIST',
    diseaseCodes: ['ALZHEIMER_EARLY', 'DEMENTIA_MILD'],
    title: { fr: 'Mémorisation d\'une liste de 5 mots' },
    description: { fr: 'Exercice de mémoire à court terme.' },
    category: 'cognitive',
    exerciseTags: ['cognitive'],
    mediaType: 'text',
    durationSeconds: 300,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Demandez à un proche de vous lire 5 mots simples',
        'Répétez-les immédiatement',
        'Faites une pause de 2 minutes',
        'Essayez de re-citer les 5 mots de mémoire',
      ],
    },
  },

  // ─── DRÉPANOCYTOSE ───────────────────────────────────────
  {
    code: 'SICKLE_HYDRATION_WALK',
    diseaseCodes: ['SICKLE_CELL'],
    title: { fr: 'Marche douce avec hydratation' },
    description: {
      fr: 'Activité physique adaptée évitant les déclencheurs de crise vaso-occlusive.',
    },
    category: 'cardiovascular',
    exerciseTags: ['educational', 'cardiovascular'],
    mediaType: 'text',
    durationSeconds: 900,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Buvez 1 grand verre d\'eau avant de commencer',
        'Marchez à un rythme léger, sans essoufflement',
        'Évitez la chaleur intense et le froid',
        'Buvez régulièrement durant la marche',
        'Arrêtez immédiatement si douleur articulaire',
      ],
    },
    safetyTags: [],
  },

  // ─── VR EXPÉRIMENTAL ─────────────────────────────────────
  {
    code: 'STROKE_VR_REACH',
    diseaseCodes: ['STROKE'],
    title: { fr: 'Atteindre des cibles (VR)' },
    description: { fr: 'Rééducation motrice immersive : attraper des objets virtuels.' },
    category: 'motor',
    exerciseTags: ['motor', 'cognitive'],
    mediaType: 'vr',
    durationSeconds: 600,
    intensity: 'medium',
    level: 'intermediate',
    instructions: {
      fr: [
        'Lancez l\'expérience VR depuis votre casque',
        'Restez assis ou debout selon vos capacités',
        'Suivez les consignes vocales pour attraper les objets',
        'Faites des pauses si fatigue',
      ],
    },
    safetyTags: ['vertigo_risk'],
    isVrEnabled: true,
    vrConfig: {
      devices: ['quest', 'webxr'],
      minDurationSeconds: 120,
      maxDurationSeconds: 900,
      hasIntenseMovements: false,
      hasStrobeEffects: false,
    },
  },
  {
    code: 'COG_VR_MEMORY',
    diseaseCodes: ['ALZHEIMER_EARLY', 'DEMENTIA_MILD', 'POST_TBI'],
    title: { fr: 'Parcours mémoire (VR)' },
    description: { fr: 'Stimulation cognitive immersive dans un environnement familier.' },
    category: 'cognitive',
    exerciseTags: ['cognitive'],
    mediaType: 'vr',
    durationSeconds: 600,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Mettez votre casque VR',
        'Suivez les indications de l\'application',
        'Mémorisez le parcours puis refaites-le',
      ],
    },
    safetyTags: ['vertigo_risk'],
    isVrEnabled: true,
    vrConfig: {
      devices: ['quest', 'webxr'],
      minDurationSeconds: 60,
      maxDurationSeconds: 600,
      hasIntenseMovements: false,
      hasStrobeEffects: false,
    },
  },

  // ─── ÉPAULE ──────────────────────────────────────────────
  {
    code: 'SHOULDER_PENDULUM',
    diseaseCodes: ['SHOULDER_PAIN', 'TENDINITIS'],
    title: { fr: 'Mouvement pendulaire de l\'épaule' },
    description: { fr: 'Décompression douce de l\'articulation de l\'épaule.' },
    category: 'flexibility',
    exerciseTags: ['flexibility', 'motor'],
    mediaType: 'text',
    durationSeconds: 240,
    intensity: 'low',
    level: 'beginner',
    instructions: {
      fr: [
        'Penché en avant, main valide appuyée sur une table',
        'Laissez pendre le bras douloureux',
        'Faites de petits cercles 10 fois dans chaque sens',
        'Restez détendu',
      ],
    },
  },

  // ─── HANCHE ──────────────────────────────────────────────
  {
    code: 'HIP_CLAMSHELL',
    diseaseCodes: ['HIP_REPLACEMENT', 'HIP_OA'],
    title: { fr: 'Coquillage (clamshell) — abducteurs' },
    description: { fr: 'Renforce les muscles latéraux de la hanche.' },
    category: 'motor',
    exerciseTags: ['motor'],
    mediaType: 'text',
    durationSeconds: 360,
    intensity: 'medium',
    level: 'beginner',
    instructions: {
      fr: [
        'Allongé sur le côté, genoux pliés à 90°',
        'Pieds joints, soulevez le genou supérieur sans bouger le bassin',
        'Tenez 2 secondes, redescendez',
        '12 répétitions par côté',
      ],
    },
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

  // Récupère les ids des maladies du starter
  const diseaseDocs = await db
    .collection('diseases')
    .find({}, { projection: { _id: 1, code: 1 } })
    .toArray();
  const diseaseIdByCode = new Map<string, any>(
    diseaseDocs.map((d) => [d.code, d._id]),
  );
  console.log(`📚 ${diseaseDocs.length} maladie(s) trouvée(s) en DB pour lier les exercices.`);

  console.log(`\n🏃 Seed de ${EXERCISES.length} exercices...`);

  for (const ex of EXERCISES) {
    const relatedDiseaseIds = ex.diseaseCodes
      .map((c) => diseaseIdByCode.get(c))
      .filter(Boolean);
    if (relatedDiseaseIds.length === 0) {
      console.log(
        `  ⚠ ${ex.code} ignoré — aucune maladie liée trouvée (codes attendus : ${ex.diseaseCodes.join(', ')})`,
      );
      continue;
    }

    await db.collection('exercises').findOneAndUpdate(
      { code: ex.code },
      {
        $set: {
          code: ex.code,
          title: ex.title,
          description: ex.description,
          relatedDiseaseIds,
          exerciseTags: ex.exerciseTags,
          category: ex.category,
          mediaType: ex.mediaType,
          mediaUrl: null,
          thumbnailUrl: null,
          durationSeconds: ex.durationSeconds,
          intensity: ex.intensity,
          level: ex.level,
          instructions: ex.instructions,
          safetyTags: ex.safetyTags ?? [],
          isVrEnabled: ex.isVrEnabled ?? false,
          vrConfig: ex.vrConfig ?? null,
          requiredPlan: 'free',
          isActive: true,
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date(), createdBy: null },
      },
      { upsert: true, returnDocument: 'after' },
    );
    console.log(
      `  ✓ ${ex.code.padEnd(28)} (${ex.category}, ${ex.level}${ex.isVrEnabled ? ', VR' : ''})`,
    );
  }

  console.log('\n✅ Exercices prêts.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
