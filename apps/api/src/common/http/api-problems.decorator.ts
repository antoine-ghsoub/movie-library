import { applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { ProblemDto } from './problem.dto.js';

const DESCRIPTIONS = {
  400: 'Invalid request: see `errors` for the fields.',
  401: 'Not signed in, or the session has expired.',
  403: 'Signed in without the required role, or the CSRF check failed.',
  404: 'Not found.',
  409: 'Conflicts with existing data.',
  429: 'Too many requests: retry after the number of seconds in the Retry-After header.',
  503: 'The server is busy: retry after the number of seconds in the Retry-After header.',
} as const;

export type ProblemStatus = keyof typeof DESCRIPTIONS;

const RETRY_AFTER = {
  'Retry-After': { description: 'Seconds to wait before retrying.', schema: { type: 'integer' } },
} as const;
const WITH_RETRY_AFTER: readonly ProblemStatus[] = [429, 503];

/**
 * Documents error responses as `application/problem+json` with the ProblemDto schema.
 * Usage: `@ApiProblems(400, 404)`. 401 and 403 come with `@Roles()`.
 */
export function ApiProblems(...statuses: ProblemStatus[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(ProblemDto),
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: DESCRIPTIONS[status],
        content: { 'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } } },
        ...(WITH_RETRY_AFTER.includes(status) ? { headers: RETRY_AFTER } : {}),
      }),
    ),
  );
}
