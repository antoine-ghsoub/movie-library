/* eslint-disable @typescript-eslint/no-unused-vars -- contract stub: parameters are used once implemented */
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
  Res,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { THROTTLE_AI } from '../../common/security/throttle.js';
import { InterpretRequestDto, InterpretResultDto } from './dto/interpret.dto.js';

@ApiTags('search')
@Controller('search')
export class SearchController {
  @Post('interpret')
  @Roles('member')
  @Throttle(THROTTLE_AI)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Turn a sentence into catalog filters (AI, with a plain-search fallback)',
    description:
      'Any AI failure is still a 200 with `source: fallback` and a `notice`. ' +
      '429 with Retry-After only when the caller is over their own limit.',
  })
  @ApiOkResponse({ type: InterpretResultDto })
  @ApiProblems(400, 429)
  interpretSearch(
    @Body() body: InterpretRequestDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<InterpretResultDto> {
    throw new NotImplementedException();
  }
}
