import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { OpenFdaProvider } from '@modules/medical-knowledge/providers/openfda.provider';
import {
  Medication,
  MedicationDocument,
  MedicationSourceProvider,
} from './schemas/medication.schema';

export interface SearchMedicationResult {
  source: 'local' | 'openfda';
  medicationId?: string;
  inn: string;
  brandName?: string | null;
  name: { fr?: string; en?: string };
  isActive: boolean;
  externalId?: string;
}

@Injectable()
export class MedicationsService {
  private readonly logger = new Logger(MedicationsService.name);

  constructor(
    @InjectModel(Medication.name)
    private readonly model: Model<MedicationDocument>,
    private readonly openFda: OpenFdaProvider,
  ) {}

  // ─── Recherche hybride local + OpenFDA ─────────────────────
  async search(q: string, limit = 20): Promise<SearchMedicationResult[]> {
    if (!q || q.trim().length < 2) return [];
    const query = q.trim();
    const re = new RegExp(query, 'i');

    // 1. Recherche locale (médicaments déjà importés et actifs ou validés)
    const locals = await this.model
      .find({
        $or: [
          { 'name.fr': re },
          { 'name.en': re },
          { inn: re },
          { brandName: re },
        ],
      })
      .limit(limit)
      .exec();

    const results: SearchMedicationResult[] = locals.map((m) => ({
      source: 'local',
      medicationId: String(m._id),
      inn: m.inn,
      brandName: m.brandName,
      name: m.name,
      isActive: m.isActive,
      externalId: m.source?.externalId ?? undefined,
    }));

    // 2. Compléter via OpenFDA si peu de résultats
    if (results.length < 5 && this.openFda.isAvailable()) {
      try {
        const externals = await this.openFda.search(query);
        for (const ext of externals) {
          // Skip si déjà en local par INN
          if (results.some((r) => r.inn === ext.inn)) continue;

          // Auto-import inactif
          const imported = await this.autoImportFromOpenFda(ext);
          results.push({
            source: 'openfda',
            medicationId: String(imported._id),
            inn: imported.inn,
            brandName: imported.brandName,
            name: imported.name,
            isActive: imported.isActive,
            externalId: imported.source.externalId ?? undefined,
          });
          if (results.length >= limit) break;
        }
      } catch (err) {
        this.logger.warn(
          `OpenFDA enrichment failed: ${err instanceof Error ? err.message : err}`,
        );
      }
    }

    return results.slice(0, limit);
  }

  async findById(id: string | Types.ObjectId): Promise<MedicationDocument> {
    const med = await this.model.findById(id).exec();
    if (!med) {
      throw new NotFoundException({
        code: 'medication_not_found',
        message: 'Médicament introuvable.',
      });
    }
    return med;
  }

  async findByInn(inn: string): Promise<MedicationDocument | null> {
    return this.model.findOne({ inn: inn.toUpperCase() }).exec();
  }

  // ─── Auto-import depuis OpenFDA ────────────────────────────
  private async autoImportFromOpenFda(ext: {
    externalId: string;
    externalUrl?: string;
    inn: string;
    brandName?: string;
    name: { fr?: string; en?: string };
    description?: { fr?: string; en?: string };
    officialAdverseEffects: string[];
    safetyHints?: Record<string, boolean | undefined>;
    rawPayload?: Record<string, unknown>;
  }): Promise<MedicationDocument> {
    // S'il existe déjà par INN, on enrichit plutôt que de doublonner
    const existing = await this.findByInn(ext.inn);
    if (existing) {
      existing.brandName = existing.brandName ?? ext.brandName ?? null;
      existing.officialAdverseEffects =
        existing.officialAdverseEffects?.length
          ? existing.officialAdverseEffects
          : ext.officialAdverseEffects;
      existing.source.lastSyncedAt = new Date();
      await existing.save();
      return existing;
    }

    return this.model.create({
      inn: ext.inn.toUpperCase(),
      brandName: ext.brandName ?? null,
      name: ext.name ?? { en: ext.inn },
      description: ext.description ?? {},
      officialAdverseEffects: ext.officialAdverseEffects ?? [],
      safetyFlags: {
        vertigoRisk: ext.safetyHints?.vertigoRisk ?? false,
        fatigueRisk: ext.safetyHints?.fatigueRisk ?? false,
        hypotensionRisk: ext.safetyHints?.hypotensionRisk ?? false,
        hypoglycemiaRisk: ext.safetyHints?.hypoglycemiaRisk ?? false,
        bleedingRisk: ext.safetyHints?.bleedingRisk ?? false,
        cardiacRisk: ext.safetyHints?.cardiacRisk ?? false,
        restHoursBeforeExercise: 0,
      },
      source: {
        provider: MedicationSourceProvider.OPENFDA,
        externalId: ext.externalId,
        externalUrl: ext.externalUrl,
        rawPayload: ext.rawPayload,
        lastSyncedAt: new Date(),
      },
      isActive: false, // validation admin obligatoire
    });
  }

  // ─── Admin ─────────────────────────────────────────────────
  async setActive(
    id: string,
    isActive: boolean,
    reviewerId: string | Types.ObjectId,
  ): Promise<MedicationDocument> {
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
        code: 'medication_not_found',
        message: 'Médicament introuvable.',
      });
    }
    return updated;
  }

  async listPendingValidation(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.model
        .find({ isActive: false })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.model.countDocuments({ isActive: false }),
    ]);
    return { items, total, page, limit };
  }
}
