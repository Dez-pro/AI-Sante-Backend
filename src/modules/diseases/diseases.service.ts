import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { WhoIcdProvider } from '@modules/medical-knowledge/providers/who-icd.provider';
import {
  Disease,
  DiseaseCategory,
  DiseaseDocument,
  DiseaseSourceProvider,
} from './schemas/disease.schema';

export interface ListDiseasesQuery {
  category?: DiseaseCategory;
  search?: string;
  includeInactive?: boolean;
}

export interface SearchDiseaseResult {
  source: 'local' | 'icd11';
  /** Présent si déjà importé en local. */
  diseaseId?: string;
  code: string;
  patientLabel: { fr?: string; en?: string };
  technicalLabel: { fr?: string; en?: string };
  category?: string;
  isActive: boolean;
  externalId?: string;
}

@Injectable()
export class DiseasesService {
  private readonly logger = new Logger(DiseasesService.name);

  constructor(
    @InjectModel(Disease.name) private readonly model: Model<DiseaseDocument>,
    private readonly whoIcd: WhoIcdProvider,
  ) {}

  // ─── Liste & lookup local ──────────────────────────────────
  async list(query: ListDiseasesQuery = {}): Promise<DiseaseDocument[]> {
    const filter: FilterQuery<DiseaseDocument> = {};
    if (!query.includeInactive) filter.isActive = true;
    if (query.category) filter.category = query.category;
    if (query.search) {
      const re = new RegExp(query.search, 'i');
      filter.$or = [
        { 'patientLabel.fr': re },
        { 'patientLabel.en': re },
        { synonyms: re },
        { code: re.source.toUpperCase() as any },
      ];
    }
    return this.model
      .find(filter)
      .sort({ category: 1, 'patientLabel.fr': 1 })
      .limit(200)
      .exec();
  }

  async findById(id: string | Types.ObjectId): Promise<DiseaseDocument> {
    const disease = await this.model.findById(id).exec();
    if (!disease) {
      throw new NotFoundException({
        code: 'disease_not_found',
        message: 'Maladie introuvable.',
      });
    }
    return disease;
  }

  async findByCode(code: string): Promise<DiseaseDocument | null> {
    return this.model.findOne({ code: code.toUpperCase() }).exec();
  }

  /**
   * Recherche hybride : interroge d'abord le catalogue local actif,
   * puis complète avec l'ICD-11 OMS si configuré.
   * Les résultats ICD-11 sont importés à la volée (inactifs jusqu'à validation admin).
   */
  async search(query: string, lang = 'fr'): Promise<SearchDiseaseResult[]> {
    if (!query || query.trim().length < 2) return [];

    // 1. Recherche locale active
    const localActive = await this.list({ search: query });
    const results: SearchDiseaseResult[] = localActive.map((d) => ({
      source: 'local',
      diseaseId: String(d._id),
      code: d.code,
      patientLabel: d.patientLabel,
      technicalLabel: d.technicalLabel,
      category: d.category,
      isActive: d.isActive,
      externalId: d.source?.externalId ?? undefined,
    }));

    // 2. Complète avec ICD-11 si peu de résultats locaux
    if (results.length < 10 && this.whoIcd.isAvailable()) {
      try {
        const externals = await this.whoIcd.search(query, lang);
        for (const ext of externals) {
          // Skip si déjà en local
          const exists = await this.model.exists({
            'source.provider': DiseaseSourceProvider.ICD11,
            'source.externalId': ext.externalId,
          });
          if (exists) continue;

          // Auto-import inactif (validation admin requise)
          const imported = await this.autoImportFromIcd(ext);
          results.push({
            source: 'icd11',
            diseaseId: String(imported._id),
            code: imported.code,
            patientLabel: imported.patientLabel,
            technicalLabel: imported.technicalLabel,
            category: imported.category,
            isActive: imported.isActive,
            externalId: ext.externalId,
          });
          if (results.length >= 30) break;
        }
      } catch (err) {
        this.logger.warn(
          `ICD-11 enrichment failed: ${err instanceof Error ? err.message : err}`,
        );
      }
    }

    return results;
  }

  // ─── Auto-import depuis ICD-11 ─────────────────────────────
  private async autoImportFromIcd(ext: {
    externalId: string;
    externalUrl?: string;
    technicalLabel: { fr?: string; en?: string };
    categoryHint?: string;
    synonymsHint?: string[];
  }): Promise<DiseaseDocument> {
    const code = `ICD11_${ext.externalId.replace(/[^A-Z0-9]/gi, '_').toUpperCase()}`;
    return this.model.create({
      code,
      patientLabel: ext.technicalLabel, // V1 = identique au technicalLabel
      technicalLabel: ext.technicalLabel,
      synonyms: ext.synonymsHint ?? [],
      category:
        (ext.categoryHint as DiseaseCategory) ?? DiseaseCategory.OTHER,
      source: {
        provider: DiseaseSourceProvider.ICD11,
        externalId: ext.externalId,
        externalUrl: ext.externalUrl,
        lastSyncedAt: new Date(),
      },
      isActive: false, // Validation admin requise avant exposition
    });
  }

  // ─── Pour le seed du starter curaté ────────────────────────
  async upsertCurated(
    code: string,
    data: Partial<Disease>,
  ): Promise<DiseaseDocument> {
    const upperCode = code.toUpperCase();
    const found = await this.model.findOne({ code: upperCode }).exec();
    if (found) {
      Object.assign(found, data);
      await found.save();
      return found;
    }
    return this.model.create({
      ...data,
      code: upperCode,
      source: data.source ?? {
        provider: DiseaseSourceProvider.CURATED,
        externalId: null,
        externalUrl: null,
        lastSyncedAt: new Date(),
      },
      isActive: data.isActive ?? true,
    });
  }

  // ─── Admin : activation ───────────────────────────────────
  async setActive(
    id: string,
    isActive: boolean,
    reviewerId: string | Types.ObjectId,
  ): Promise<DiseaseDocument> {
    const updated = await this.model
      .findByIdAndUpdate(
        id,
        {
          isActive,
          reviewedBy: new Types.ObjectId(String(reviewerId)),
          reviewedAt: new Date(),
        },
        { new: true },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException({
        code: 'disease_not_found',
        message: 'Maladie introuvable.',
      });
    }
    return updated;
  }
}
