/* eslint-disable @typescript-eslint/no-unused-vars -- contract stub: parameters are used once implemented */
import { Controller, Get, NotImplementedException, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ParseIdPipe } from '../../common/http/parse-id.pipe.js';
import { PersonDetailDto, PersonListDto, PersonQueryDto } from './dto/person.dto.js';

@ApiTags('catalog')
@Controller('people')
export class PeopleController {
  @Get()
  @Public()
  @ApiOperation({ summary: 'Find people by name prefix (people picker)' })
  @ApiOkResponse({ type: PersonListDto })
  @ApiProblems(400)
  searchPeople(@Query() query: PersonQueryDto): PersonListDto {
    throw new NotImplementedException();
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'A person with the movies they directed and acted in' })
  @ApiOkResponse({ type: PersonDetailDto })
  @ApiProblems(400, 404)
  getPerson(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser | null,
  ): PersonDetailDto {
    throw new NotImplementedException();
  }
}
