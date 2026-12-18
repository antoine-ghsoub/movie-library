import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/access.decorators.js';
import { CatalogRepository } from './catalog.repository.js';
import { CatalogFacetsDto } from './dto/facets.dto.js';

@ApiTags('catalog')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogRepository) {}

  @Get('facets')
  @Public()
  @ApiOperation({
    summary: 'Filter options: genres and languages with counts, year and runtime ranges',
  })
  @ApiOkResponse({ type: CatalogFacetsDto })
  getCatalogFacets(): CatalogFacetsDto {
    const ranges = this.catalog.ranges();
    return {
      genres: this.catalog.genreCounts(),
      languages: this.catalog.languageCounts(),
      years: { min: ranges.yearMin, max: ranges.yearMax },
      runtime: { min: ranges.runtimeMin, max: ranges.runtimeMax },
    };
  }
}
