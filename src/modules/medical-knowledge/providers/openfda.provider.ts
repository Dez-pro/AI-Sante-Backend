import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ExternalMedicationResult,
  MedicationProvider,
} from '../interfaces/medical-knowledge.interface';

const API_BASE = 'https://api.fda.gov/drug/label.json';

/**
 * Provider OpenFDA — données officielles FDA américaine.
 *
 * Sans clé API : 240 requêtes/minute, 1000/jour par IP.
 * Avec clé API (gratuite à https://open.fda.gov/apis/authentication/) :
 *   240 req/min, 120 000/jour.
 *
 * En cas d'erreur ou rate-limit, on retourne [] et le service tombe sur le local.
 */
@Injectable()
export class OpenFdaProvider implements MedicationProvider {
  private readonly logger = new Logger(OpenFdaProvider.name);

  constructor(private readonly config: ConfigService) {}

  isAvailable(): boolean {
    // OpenFDA marche sans auth, on est donc toujours dispo en théorie.
    return true;
  }

  async search(query: string): Promise<ExternalMedicationResult[]> {
    try {
      const sanitized = query.trim().replace(/[^a-zA-Z0-9\s-]/g, '');
      if (sanitized.length < 2) return [];

      const url = new URL(API_BASE);
      // Recherche dans plusieurs champs
      url.searchParams.set(
        'search',
        `(openfda.generic_name:"${sanitized}" OR openfda.brand_name:"${sanitized}" OR openfda.substance_name:"${sanitized}")`,
      );
      url.searchParams.set('limit', '10');

      const apiKey = this.config.get<string>('medicalKnowledge.openfda.apiKey');
      if (apiKey) url.searchParams.set('api_key', apiKey);

      const response = await fetch(url, { headers: { Accept: 'application/json' } });

      if (response.status === 404) {
        // OpenFDA renvoie 404 quand aucun résultat
        return [];
      }
      if (!response.ok) {
        this.logger.warn(`OpenFDA search failed (${response.status})`);
        return [];
      }

      const data = (await response.json()) as { results?: any[] };
      if (!Array.isArray(data.results)) return [];

      return data.results
        .map((r) => this.normalize(r))
        .filter((r): r is ExternalMedicationResult => r !== null);
    } catch (err) {
      this.logger.error(
        `OpenFDA search error: ${err instanceof Error ? err.message : err}`,
      );
      return [];
    }
  }

  async getById(externalId: string): Promise<ExternalMedicationResult | null> {
    try {
      const url = new URL(API_BASE);
      url.searchParams.set('search', `set_id:"${externalId}"`);
      url.searchParams.set('limit', '1');

      const apiKey = this.config.get<string>('medicalKnowledge.openfda.apiKey');
      if (apiKey) url.searchParams.set('api_key', apiKey);

      const response = await fetch(url);
      if (!response.ok) return null;
      const data = (await response.json()) as { results?: any[] };
      if (!Array.isArray(data.results) || data.results.length === 0) return null;
      return this.normalize(data.results[0]);
    } catch (err) {
      this.logger.error(
        `OpenFDA getById error: ${err instanceof Error ? err.message : err}`,
      );
      return null;
    }
  }

  // ─── Normalisation OpenFDA → format AI-Sante ────────────────
  private normalize(record: any): ExternalMedicationResult | null {
    const fda = record.openfda ?? {};
    const inn = (fda.generic_name?.[0] ?? fda.substance_name?.[0] ?? '')
      .toString()
      .toUpperCase()
      .trim();
    if (!inn) return null;

    const brand = fda.brand_name?.[0] ?? null;
    const externalId = record.set_id ?? record.id;

    // Effets indésirables : champs OpenFDA pertinents
    const adverseEffects: string[] = [];
    const fields = [
      'adverse_reactions',
      'warnings',
      'precautions',
      'warnings_and_cautions',
    ];
    for (const f of fields) {
      const val = record[f];
      if (Array.isArray(val) && val.length > 0) {
        // On garde les premières phrases pour rester concis
        adverseEffects.push(
          ...val.flatMap((t: string) =>
            String(t)
              .split(/\.\s+/)
              .map((s) => s.trim())
              .filter((s) => s.length > 10 && s.length < 500)
              .slice(0, 5),
          ),
        );
      }
    }

    return {
      externalId: String(externalId ?? `${inn}-unknown`),
      externalUrl: externalId
        ? `https://api.fda.gov/drug/label.json?search=set_id:${externalId}`
        : undefined,
      inn,
      brandName: brand,
      name: { en: brand ?? inn, fr: undefined },
      description: {
        en: record.description?.[0]
          ?.toString()
          .slice(0, 1000),
      },
      officialAdverseEffects: [...new Set(adverseEffects)].slice(0, 15),
      safetyHints: this.deduceSafetyHints(record),
      rawPayload: {
        set_id: externalId,
        generic_name: fda.generic_name,
        brand_name: fda.brand_name,
        substance_name: fda.substance_name,
        manufacturer_name: fda.manufacturer_name,
      },
    };
  }

  private deduceSafetyHints(record: any) {
    const text = JSON.stringify(record).toLowerCase();
    return {
      vertigoRisk: /dizziness|vertigo|lighthead/.test(text),
      fatigueRisk: /drowsiness|somnolence|fatigue|sedation/.test(text),
      hypotensionRisk: /hypotens|low blood pressure|orthostatic/.test(text),
      hypoglycemiaRisk: /hypoglyc|low blood (glucose|sugar)/.test(text),
      bleedingRisk: /bleeding|hemorrhage|anticoagulan|warfarin|heparin/.test(text),
      cardiacRisk: /qt prolong|arrhythmia|tachycardia|bradycardia/.test(text),
    };
  }
}
