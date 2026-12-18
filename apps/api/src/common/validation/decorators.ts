// Small DTO decorators shared by the feature modules.
import { Transform } from 'class-transformer';
import { ValidateBy, type ValidationArguments, type ValidationOptions } from 'class-validator';
import { isAllowedPosterUrl, maxMovieYear, MIN_MOVIE_YEAR, POSTER_HOSTS } from '../domain.js';

/** Trims surrounding whitespace from a string property (other types pass through). */
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

/** Trims and lower-cases an e-mail address, so lookups and the unique index ignore case. */
export function NormaliseEmail(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
}

/**
 * For repeatable query parameters: `?genre=drama` arrives as a string, `?genre=a&genre=b` as an
 * array. This always gives the handler an array (or undefined when absent).
 */
export function ToArray(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    value === undefined || Array.isArray(value) ? value : [value],
  );
}

/**
 * Integer year from 1888 to five years after the current year. The upper bound is computed when
 * the value is validated, so a long-running server does not freeze it at its start date.
 */
export function IsReleaseYear(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isReleaseYear',
      validator: {
        validate: (value: unknown) =>
          Number.isInteger(value) &&
          (value as number) >= MIN_MOVIE_YEAR &&
          (value as number) <= maxMovieYear(),
        defaultMessage: (args?: ValidationArguments) =>
          `${args?.property ?? 'year'} must be an integer from ${MIN_MOVIE_YEAR} to ${maxMovieYear()}`,
      },
    },
    options,
  );
}

/** A poster URL: https, on one of POSTER_HOSTS, without a user name, password or port. */
export function IsPosterUrl(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isPosterUrl',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && isAllowedPosterUrl(value),
        defaultMessage: (args?: ValidationArguments) =>
          `${args?.property ?? 'posterUrl'} must be an https URL on one of these hosts: ` +
          `${POSTER_HOSTS.join(', ')} (without a user name, password or port)`,
      },
    },
    options,
  );
}

/** Fails when this property and `sibling` are both set: `{ id }` or `{ name }`, never both. */
export function ExclusiveWith(sibling: string, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'exclusiveWith',
      constraints: [sibling],
      validator: {
        validate: (value: unknown, args?: ValidationArguments) =>
          value === undefined ||
          (args?.object as Record<string, unknown> | undefined)?.[sibling] === undefined,
        defaultMessage: (args?: ValidationArguments) =>
          `${args?.property ?? 'value'} and ${sibling} cannot both be set`,
      },
    },
    options,
  );
}
