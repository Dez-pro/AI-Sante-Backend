/* eslint-disable no-console */
/**
 * Diagnostic des connexions aux APIs médicales.
 * Usage : pnpm test:medical-apis
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

loadEnvFile();
function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) {
    console.log('⚠ Aucun fichier .env trouvé à la racine du projet.');
    return;
  }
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

const C = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
  bold: '\x1b[1m',
};
const header = (t: string) => console.log(`\n${C.bold}${C.cyan}━━━ ${t} ━━━${C.reset}\n`);
const ok = (m: string) => console.log(`${C.green}✓${C.reset} ${m}`);
const fail = (m: string) => console.log(`${C.red}✗${C.reset} ${m}`);
const warn = (m: string) => console.log(`${C.yellow}⚠${C.reset} ${m}`);
const info = (m: string) => console.log(`${C.gray}  ${m}${C.reset}`);
function redact(s?: string): string {
  if (!s) return '(non défini)';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}...${s.slice(-4)} (longueur ${s.length})`;
}

// ─── DEBUG : que voit-on dans .env ? ──────────────────────
function debugEnv() {
  header('Diagnostic du fichier .env');
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) {
    fail(`.env introuvable à ${envPath}`);
    return;
  }
  ok(`.env trouvé à ${envPath}`);
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const keys: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    keys.push(t.slice(0, eq).trim());
  }
  info(`Variables détectées : ${keys.length}`);
  const expected = [
    'MONGO_URI',
    'MONGO_DB_NAME',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'OPENFDA_API_KEY',
    'WHO_ICD_CLIENT_ID',
    'WHO_ICD_CLIENT_SECRET',
  ];
  for (const k of expected) {
    if (keys.includes(k)) {
      const v = process.env[k];
      console.log(
        `  ${C.green}✓${C.reset} ${k.padEnd(25)} = ${v && v.length > 0 ? `[défini, ${v.length} chars]` : `${C.red}[VIDE]${C.reset}`}`,
      );
    } else {
      // Recherche d'un nom approchant (typo)
      const approx = keys.find((kk) =>
        kk.toLowerCase().replace(/[_-]/g, '').includes(
          k.toLowerCase().replace(/[_-]/g, '').slice(0, 8),
        ),
      );
      if (approx) {
        console.log(
          `  ${C.yellow}?${C.reset} ${k.padEnd(25)} ${C.yellow}MANQUE — peut-être présent sous le nom : ${approx}${C.reset}`,
        );
      } else {
        console.log(`  ${C.red}✗${C.reset} ${k.padEnd(25)} ${C.red}ABSENT${C.reset}`);
      }
    }
  }
}

// ─── TEST OpenFDA ────────────────────────────────────────
async function testOpenFda() {
  header('Test OpenFDA');
  const apiKey = process.env.OPENFDA_API_KEY;
  console.log(`Clé API : ${redact(apiKey)}`);

  // OpenFDA est une base USA → essayer plusieurs molécules
  // Important : "paracetamol" (EU) = "acetaminophen" (USA)
  const queries = ['acetaminophen', 'ibuprofen', 'metformin', 'warfarin'];
  let success = false;

  for (const q of queries) {
    const url = new URL('https://api.fda.gov/drug/label.json');
    url.searchParams.set(
      'search',
      `(openfda.generic_name:"${q}" OR openfda.brand_name:"${q}")`,
    );
    url.searchParams.set('limit', '2');
    if (apiKey) url.searchParams.set('api_key', apiKey);

    try {
      const t0 = Date.now();
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      const ms = Date.now() - t0;

      if (response.status === 404) {
        warn(`"${q}" → 404 (pas de label trouvé)`);
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        fail(`"${q}" → HTTP ${response.status} — clé API invalide ou révoquée`);
        return false;
      }
      if (response.status === 429) {
        fail(`"${q}" → HTTP 429 — quota dépassé`);
        return false;
      }
      if (!response.ok) {
        fail(`"${q}" → HTTP ${response.status}`);
        continue;
      }

      const data = (await response.json()) as any;
      const count = data.results?.length ?? 0;
      if (count > 0) {
        ok(`"${q}" → ${count} résultat(s) (${ms}ms)`);
        const first = data.results[0];
        const fda = first.openfda ?? {};
        info(`INN: ${fda.generic_name?.[0] ?? '?'}  |  Brand: ${fda.brand_name?.[0] ?? '?'}`);
        const remaining = response.headers.get('x-ratelimit-remaining');
        const limit = response.headers.get('x-ratelimit-limit');
        if (remaining && limit) info(`Quota: ${remaining}/${limit}`);
        success = true;
        break;
      }
    } catch (err) {
      fail(`"${q}" → erreur réseau : ${err instanceof Error ? err.message : err}`);
    }
  }

  if (success) {
    ok(`OpenFDA fonctionne. Note: utiliser les noms anglais USA (ex: "acetaminophen" pour paracétamol).`);
    return true;
  }
  fail(`Aucune des molécules testées n'a fonctionné.`);
  return false;
}

// ─── TEST WHO ICD-11 ─────────────────────────────────────
async function testWhoIcd() {
  header('Test WHO ICD-11 (OMS)');
  const clientId = process.env.WHO_ICD_CLIENT_ID;
  const clientSecret = process.env.WHO_ICD_CLIENT_SECRET;
  console.log(`Client ID     : ${redact(clientId)}`);
  console.log(`Client Secret : ${redact(clientSecret)}`);

  if (!clientId || !clientSecret) {
    fail('WHO_ICD_CLIENT_ID et/ou WHO_ICD_CLIENT_SECRET non définis.');
    info('Vérifie le nom exact des variables dans ton .env (voir diagnostic ci-dessus).');
    return false;
  }

  let token: string;
  try {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'icdapi_access',
      client_id: clientId,
      client_secret: clientSecret,
    });
    const tokenResponse = await fetch(
      'https://icdaccessmanagement.who.int/connect/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
    );
    if (!tokenResponse.ok) {
      fail(`Token endpoint HTTP ${tokenResponse.status}`);
      const text = await tokenResponse.text();
      info(`Body : ${text.slice(0, 300)}`);
      info('Causes possibles : ClientId/Secret incorrect, compte non validé, espace parasite.');
      return false;
    }
    const tokenData = (await tokenResponse.json()) as any;
    token = tokenData.access_token;
    if (!token) {
      fail('Aucun access_token dans la réponse');
      return false;
    }
    ok(`Token OAuth2 obtenu (expire dans ${tokenData.expires_in}s)`);
  } catch (err) {
    fail(`Erreur récupération token : ${err instanceof Error ? err.message : err}`);
    return false;
  }

  // Recherche multi-termes pour valider
  const searches = [
    { q: 'infarctus', lang: 'fr', label: 'infarctus en FR' },
    { q: 'stroke', lang: 'en', label: 'stroke en EN' },
    { q: 'diabetes', lang: 'en', label: 'diabetes en EN' },
  ];
  let anyHit = false;
  for (const s of searches) {
    try {
      const url = new URL('https://id.who.int/icd/release/11/2024-01/mms/search');
      url.searchParams.set('q', s.q);
      url.searchParams.set('useFlexisearch', 'true');
      url.searchParams.set('flatResults', 'true');
      url.searchParams.set('includeKeywordResult', 'true');

      const t0 = Date.now();
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Accept-Language': s.lang,
          'API-Version': 'v2',
        },
      });
      const ms = Date.now() - t0;

      if (!response.ok) {
        warn(`"${s.label}" → HTTP ${response.status}`);
        continue;
      }
      const data = (await response.json()) as any;
      const entities = data.destinationEntities ?? [];
      if (entities.length > 0) {
        ok(`"${s.label}" → ${entities.length} entité(s) (${ms}ms)`);
        const first = (entities[0].title ?? '').replace(/<[^>]*>/g, '');
        info(`Top: ${first}`);
        anyHit = true;
      } else {
        warn(`"${s.label}" → 0 résultat`);
      }
    } catch (err) {
      fail(`Erreur recherche : ${err instanceof Error ? err.message : err}`);
    }
  }
  if (!anyHit) {
    fail(`Aucune des recherches n'a renvoyé de résultats — vérifie la version du Release dans le code.`);
    return false;
  }
  return true;
}

// ─── MAIN ─────────────────────────────────────────────────
async function main() {
  console.log(`${C.bold}🩺 AI-Sante — Diagnostic des APIs médicales${C.reset}`);
  console.log(`Date : ${new Date().toISOString()}`);

  debugEnv();
  const openFdaOk = await testOpenFda();
  const whoIcdOk = await testWhoIcd();

  header('Résumé');
  console.log(`OpenFDA       : ${openFdaOk ? `${C.green}OK${C.reset}` : `${C.red}KO${C.reset}`}`);
  console.log(`WHO ICD-11    : ${whoIcdOk ? `${C.green}OK${C.reset}` : `${C.red}KO${C.reset}`}`);
  if (openFdaOk && whoIcdOk) {
    console.log(`\n${C.green}${C.bold}✅ Tout est OK.${C.reset}`);
  }
}

main().catch((err) => {
  console.error('💥 Erreur fatale :', err);
  process.exit(1);
});
