import { Controller, Get, NotImplementedException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/access.decorators.js';
import { CatalogFacetsDto } from './dto/facets.dto.js';

@ApiTags('catalog')
@Controller('catalog')
export class CatalogController {
  @Get('facets')
  @Public()
  @ApiOperation({
    summary: 'Filter options: genres and languages with counts, year and runtime ranges',
  })
  @ApiOkResponse({ type: CatalogFacetsDto })
  getCatalogFacets(): CatalogFacetsDto {
    throw new NotImplementedException();
  }
}
