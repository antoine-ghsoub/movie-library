import { HttpStatus, Injectable, type ArgumentMetadata, type PipeTransform } from '@nestjs/common';
import { ProblemException } from './problem.exception.js';

/** Positive integer without sign, leading zeros or exponent, small enough to be a safe integer. */
const ID_PATTERN = /^[1-9][0-9]{0,14}$/;

/**
 * Parses a route parameter as a database id: `@Param('id', ParseIdPipe) id: number`.
 * Anything else is a 400 problem naming the parameter, so `/movies/abc` never reaches a query.
 */
@Injectable()
export class ParseIdPipe implements PipeTransform<string, number> {
  transform(value: string, metadata: ArgumentMetadata): number {
    if (!ID_PATTERN.test(value)) {
      const path = metadata.data ?? 'id';
      throw new ProblemException({
        status: HttpStatus.BAD_REQUEST,
        detail: 'The request is invalid.',
        errors: [{ path, message: `${path} must be a positive integer` }],
      });
    }
    return Number(value);
  }
}
