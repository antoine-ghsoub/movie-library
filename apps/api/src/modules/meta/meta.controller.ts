import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/access.decorators.js';
import { MetaDto } from './dto/meta.dto.js';
import { MetaService } from './meta.service.js';

@ApiTags('meta')
@Controller('meta')
export class MetaController {
  constructor(private readonly meta: MetaService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Server facts for the SPA: demo logins, AI, registration, posters' })
  @ApiOkResponse({ type: MetaDto })
  getMeta(): MetaDto {
    return this.meta.getMeta();
  }
}
