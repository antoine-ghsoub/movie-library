import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { ProblemException, type FieldError } from './problem.exception.js';

/**
 * Flattens class-validator's nested errors into `{ path, message }` pairs with dotted paths:
 * an invalid `name` in the second director becomes `directors.1.name`.
 */
export function flattenValidationErrors(errors: ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const path = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({ path, message }));
    return [...own, ...flattenValidationErrors(error.children ?? [], path)];
  });
}

/**
 * The global ValidationPipe:
 * - whitelist + forbidNonWhitelisted: unknown properties are rejected, not silently dropped;
 * - transform: handlers receive DTO instances, with `@Type(() => Number)` conversions and defaults;
 * - no implicit conversion: every conversion is declared on the DTO (so "false" never becomes true);
 * - failures become a 400 problem with one entry per failed constraint in `errors`.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new ProblemException({
        status: HttpStatus.BAD_REQUEST,
        detail: 'The request is invalid.',
        errors: flattenValidationErrors(errors),
      }),
  });
}
