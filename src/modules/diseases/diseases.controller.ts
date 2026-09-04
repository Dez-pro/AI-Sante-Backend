import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DiseasesService } from './diseases.service';
import { DiseaseCategory } from './schemas/disease.schema';

@ApiTags('Diseases')
@ApiBearerAuth('bearerAuth')
@Controller('diseases')
export class DiseasesController {
  constructor(private readonly diseases: DiseasesService) {}

  @Get()
  @ApiOperation({ summary: 'Catalogue actif des maladies (curaté + validé).' })
  async list(
    @Query('category') category?: DiseaseCategory,
    @Query('search') search?: string,
  ) {
    return this.diseases.list({ category, search });
  }

  @Get('search')
  @ApiOperation({
    summary:
      'Recherche maladies — combine catalogue local + référentiel OMS ICD-11 (auto-import inactif).',
  })
  async search(
    @Query('q') q: string,
    @Query('lang') lang?: string,
  ) {
    return this.diseases.search(q ?? '', lang ?? 'fr');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’une maladie par id.' })
  async getOne(@Param('id') id: string) {
    return this.diseases.findById(id);
  }
}
