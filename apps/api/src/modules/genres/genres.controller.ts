import { Controller, Get, NotImplementedException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/access.decorators.js';
import { GenreListDto } from './dto/genre.dto.js';

@ApiTags('catalog')
@Controller('genres')
export class GenresController {
  @Get()
  @Public()
  @ApiOperation({ summary: 'All genres, by name' })
  @ApiOkResponse({ type: GenreListDto })
  listGenres(): GenreListDto {
    throw new NotImplementedException();
  }
}
