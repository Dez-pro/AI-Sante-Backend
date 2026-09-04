import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MedicationsService } from './medications.service';
import { MedicalNarrativeService } from './services/medical-narrative.service';

@ApiTags('Medications')
@ApiBearerAuth('bearerAuth')
@Controller('medications')
export class MedicationsController {
  constructor(
    private readonly meds: MedicationsService,
    private readonly narrative: MedicalNarrativeService,
  ) {}

  @Get('search')
  @ApiOperation({
    summary:
      'Recherche médicaments — local + OpenFDA (auto-import inactif jusqu’à validation admin).',
  })
  async search(@Query('q') q: string, @Query('limit') limit?: string) {
    if (!q || q.trim().length < 2) {
      throw new BadRequestException({
        code: 'query_too_short',
        message: 'La recherche doit contenir au moins 2 caractères.',
      });
    }
    const lim = limit ? Math.min(parseInt(limit, 10) || 20, 50) : 20;
    return this.meds.search(q.trim(), lim);
  }

  @Get(':id/narrative')
  @ApiOperation({
    summary:
      'Reformulation IA en français accessible (générée à la demande, mise en cache).',
  })
  async getNarrative(
    @Param('id') id: string,
    @Query('refresh') refresh?: string,
  ) {
    const force = refresh === 'true';
    return this.narrative.getOrGenerateNarrative(id, force);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’un médicament.' })
  async getOne(@Param('id') id: string) {
    const med = await this.meds.findById(id);
    return {
      id: med._id,
      inn: med.inn,
      brandName: med.brandName,
      name: med.name,
      description: med.description,
      officialAdverseEffects: med.officialAdverseEffects,
      narrativeFr: med.narrativeFr, // null en V1, généré en Sprint 5
      safetyFlags: med.safetyFlags,
      interactions: med.interactions,
      isActive: med.isActive,
      source: {
        provider: med.source.provider,
        externalUrl: med.source.externalUrl,
        lastSyncedAt: med.source.lastSyncedAt,
      },
      disclaimer:
        'Cette information provient de sources officielles publiques et ne remplace pas l’avis d’un professionnel de santé.',
    };
  }
}
