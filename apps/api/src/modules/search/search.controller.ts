import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { THROTTLE_AI } from '../../common/security/throttle.js';
import { InterpretRequestDto, InterpretResultDto } from './dto/interpret.dto.js';
import { clientAddressKey } from './limits/address-key.js';
import { SearchService } from './search.service.js';

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Post('interpret')
  @Roles('member')
  @Throttle(THROTTLE_AI)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Turn a sentence into catalog filters (AI, with a plain-search fallback)',
    description:
      'Any AI failure is still a 200 with `source: fallback` and a `notice`. ' +
      '429 with Retry-After only when the caller is over their own limit ' +
      '(per account and per client address).',
  })
  @ApiOkResponse({ type: InterpretResultDto })
  @ApiProblems(400, 429)
  async interpretSearch(
    @Body() body: InterpretRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<InterpretResultDto> {
    const outcome = await this.search.interpret(body.query, {
      userId: user.id,
      isDemo: user.isDemo,
      addressKey: clientAddressKey(request.ip),
    });
    // Also sent with an `ai_busy` answer, so the client knows when asking again makes sense.
    if (outcome.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(outcome.retryAfterSeconds));
    }
    if (outcome.kind === 'limited') {
      throw new ProblemException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        detail:
          'You have reached the AI search limit (3 questions a minute, 20 a day). ' +
          'Try again later (see Retry-After), or use the normal search.',
      });
    }
    return outcome.result;
  }
}
