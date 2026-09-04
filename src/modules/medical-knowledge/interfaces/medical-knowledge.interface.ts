/**
 * Résultat normalisé d'une recherche de maladie depuis une source externe.
 */
export interface ExternalDiseaseResult {
  externalId: string;
  externalUrl?: string;
  technicalLabel: { fr?: string; en?: string };
  /** Catégorie devinée à partir du chapitre ICD-11. */
  categoryHint?: string;
  synonymsHint?: string[];
}

/**
 * Résultat normalisé d'une recherche de médicament.
 */
export interface ExternalMedicationResult {
  externalId: string;
  externalUrl?: string;
  inn: string;
  brandName?: string;
  name: { fr?: string; en?: string };
  description?: { fr?: string; en?: string };
  officialAdverseEffects: string[];
  /** Drapeaux de sécurité déduits du label (best-effort, non-exhaustifs). */
  safetyHints?: {
    vertigoRisk?: boolean;
    fatigueRisk?: boolean;
    hypotensionRisk?: boolean;
    hypoglycemiaRisk?: boolean;
    bleedingRisk?: boolean;
    cardiacRisk?: boolean;
  };
  /** Données brutes pour audit/source. */
  rawPayload?: Record<string, unknown>;
}

export interface DiseaseProvider {
  /** Recherche live dans la source officielle. */
  search(query: string, lang?: string): Promise<ExternalDiseaseResult[]>;
  /** Disponibilité réelle (auth/credentials configurés ?). */
  isAvailable(): boolean;
}

export interface MedicationProvider {
  search(query: string): Promise<ExternalMedicationResult[]>;
  /** Récupère le détail d'un médicament par son externalId. */
  getById?(externalId: string): Promise<ExternalMedicationResult | null>;
  isAvailable(): boolean;
}
