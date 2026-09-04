import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DiseaseProvider,
  ExternalDiseaseResult,
} from '../interfaces/medical-knowledge.interface';

const TOKEN_ENDPOINT = 'https://icdaccessmanagement.who.int/connect/token';
const API_BASE = 'https://id.who.int/icd';
const RELEASE_PATH = 'release/11/2024-01/mms'; // Mortality and Morbidity Statistics
const TOKEN_TTL_MS = 50 * 60 * 1000; // tokens valides ~1h, on refresh à 50min

interface TokenCache {
  token: string;
  expiresAt: number;
}

/**
 * Provider OMS ICD-11 — référentiel mondial des maladies (~17 000 codes).
 *
 * Inscription gratuite : https://icd.who.int/icdapi
 * Variables d'env requises : WHO_ICD_CLIENT_ID, WHO_ICD_CLIENT_SECRET
 *
 * Si non configuré, `isAvailable()` retourne false et les services
 * tombent en fallback sur le catalogue local uniquement.
 */
@Injectable()
export class WhoIcdProvider implements DiseaseProvider {
  private readonly logger = new Logger(WhoIcdProvider.name);
  private tokenCache: TokenCache | null = null;

  constructor(private readonly config: ConfigService) {}

  isAvailable(): boolean {
    return !!(
      this.config.get<string>('medicalKnowledge.who.clientId') &&
      this.config.get<string>('medicalKnowledge.who.clientSecret')
    );
  }

  async search(query: string, lang = 'fr'): Promise<ExternalDiseaseResult[]> {
    if (!this.isAvailable()) return [];

    try {
      const token = await this.getToken();
      const url = new URL(`${API_BASE}/${RELEASE_PATH}/search`);
      url.searchParams.set('q', query);
      url.searchParams.set('subtreeFilterUsesFoundationDescendants', 'false');
      url.searchParams.set('includeKeywordResult', 'true');
      url.searchParams.set('useFlexisearch', 'true');
      url.searchParams.set('flatResults', 'true');
      url.searchParams.set('highlightingEnabled', 'false');

      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Accept-Language': lang,
          'API-Version': 'v2',
        },
      });

      if (!response.ok) {
        this.logger.warn(`WHO ICD search failed (${response.status})`);
        return [];
      }

      const data = (await response.json()) as { destinationEntities?: any[] };
      if (!Array.isArray(data.destinationEntities)) return [];

      return data.destinationEntities.slice(0, 20).map((e) => ({
        externalId: this.extractIdFromUri(e.id),
        externalUrl: e.id,
        technicalLabel: {
          [lang]: this.stripHtml(e.title),
        } as { fr?: string; en?: string },
        categoryHint: this.guessCategoryFromChapter(e.chapter),
        synonymsHint: Array.isArray(e.matchingPVs)
          ? (e.matchingPVs as any[])
              .map((p) => this.stripHtml(p.label))
              .filter((s): s is string => !!s)
          : [],
      }));
    } catch (err) {
      this.logger.error(
        `WHO ICD search error: ${err instanceof Error ? err.message : err}`,
      );
      return [];
    }
  }

  private async getToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    const clientId = this.config.getOrThrow<string>(
      'medicalKnowledge.who.clientId',
    );
    const clientSecret = this.config.getOrThrow<string>(
      'medicalKnowledge.who.clientSecret',
    );

    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'icdapi_access',
      client_id: clientId,
      client_secret: clientSecret,
    });

    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      throw new Error(`Failed to obtain WHO ICD token (${response.status})`);
    }

    const data = (await response.json()) as { access_token: string };
    this.tokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + TOKEN_TTL_MS,
    };
    return data.access_token;
  }

  private extractIdFromUri(uri: string | undefined): string {
    if (!uri) return '';
    const parts = uri.split('/');
    return parts[parts.length - 1] ?? uri;
  }

  private stripHtml(html: string | undefined): string | undefined {
    if (!html) return undefined;
    return html.replace(/<[^>]*>/g, '').trim();
  }

  private guessCategoryFromChapter(chapter?: string): string | undefined {
    if (!chapter) return undefined;
    // Quelques chapitres ICD-11 et leur catégorie AI-Sante
    const map: Record<string, string> = {
      '01': 'infectious',
      '02': 'oncology',
      '04': 'autoimmune',
      '05': 'metabolic',
      '06': 'mental_health',
      '08': 'neurological',
      '09': 'cognitive',
      '10': 'cognitive',
      '11': 'cardiovascular',
      '12': 'respiratory',
      '15': 'musculoskeletal',
    };
    return map[chapter] ?? 'other';
  }
}
