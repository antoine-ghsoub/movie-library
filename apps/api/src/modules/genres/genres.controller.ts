import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/access.decorators.js';
import { GenreListDto } from './dto/genre.dto.js';
import { GenresRepository } from './genres.repository.js';

@ApiTags('catalog')
@Controller('genres')
export class GenresController {
  constructor(private readonly genres: GenresRepository) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'All genres, by name' })
  @ApiOkResponse({ type: GenreListDto })
  listGenres(): GenreListDto {
    return { items: this.genres.listByName() };
  }
}
