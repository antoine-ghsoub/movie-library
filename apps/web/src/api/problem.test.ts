import { act, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/error';
import { toMovieCardData } from '@/api/mappers';
import { describeApiError, firstErrorPerField, mapServerErrors } from '@/api/problem';
import type { Problem, ProblemFieldError } from '@/api/types';
import { makeMovieSummary } from '@/test/fixtures';

function validationError(errors: ProblemFieldError[]) {
  const problem: Problem = {
    type: 'about:blank',
    title: 'Bad Request',
    status: 400,
    detail: 'The request is invalid.',
    instance: '/api/v1/movies',
    requestId: 'req-1',
    errors,
  };
  return new ApiError({ status: 400, problem });
}

interface MovieForm {
  title: string;
  year: string;
  directors: { name: string }[];
  genres: string[];
}

function renderForm() {
  return renderHook(() =>
    useForm<MovieForm>({
      defaultValues: { title: '', year: '', directors: [{ name: '' }], genres: [] },
    }),
  );
}

describe('mapServerErrors', () => {
  it('puts the first message of each field on that field', () => {
    const { result } = renderForm();
    const error = validationError([
      { path: 'title', message: 'title should not be empty' },
      { path: 'title', message: 'title must be shorter than 200 characters' },
      { path: 'directors.0.name', message: 'name should not be empty' },
    ]);

    let outcome!: ReturnType<typeof mapServerErrors>;
    act(() => {
      outcome = mapServerErrors(error, result.current);
    });

    expect(outcome).toEqual({ fieldCount: 2, formMessage: null });
    expect(result.current.getFieldState('title').error).toMatchObject({
      type: 'server',
      message: 'Title should not be empty',
    });
    expect(result.current.getFieldState('directors.0.name').error?.message).toBe(
      'Name should not be empty',
    );
  });

  it('renames server fields the form calls differently', () => {
    const { result } = renderForm();
    act(() => {
      mapServerErrors(
        validationError([{ path: 'genreSlugs', message: 'genreSlugs must contain 1 element' }]),
        result.current,
        { rename: { genreSlugs: 'genres' } },
      );
    });
    expect(result.current.getFieldState('genres').error?.message).toBe(
      'GenreSlugs must contain 1 element',
    );
  });

  it('returns messages for fields the form does not have', () => {
    const { result } = renderForm();
    let outcome!: ReturnType<typeof mapServerErrors>;
    act(() => {
      outcome = mapServerErrors(
        validationError([
          { path: 'cursor', message: 'cursor is invalid' },
          { path: 'year', message: 'year must not be less than 1888' },
        ]),
        result.current,
      );
    });
    expect(outcome).toEqual({ fieldCount: 1, formMessage: 'Cursor is invalid' });
  });

  it('describes errors that are not about fields', () => {
    const { result } = renderForm();
    const forbidden = new ApiError({ status: 403 });
    expect(mapServerErrors(forbidden, result.current)).toEqual({
      fieldCount: 0,
      formMessage: 'You do not have permission to do that.',
    });
    expect(mapServerErrors(new Error('boom'), result.current).formMessage).toBe(
      'Something went wrong. Please try again.',
    );
  });
});

describe('firstErrorPerField', () => {
  it('ignores anything that is not an API error', () => {
    expect(firstErrorPerField(new Error('x')).size).toBe(0);
  });
});

describe('describeApiError', () => {
  it.each([
    [
      new ApiError({ status: 0 }),
      'Could not reach the server. Check your connection and try again.',
    ],
    [new ApiError({ status: 401 }), 'Your session has ended. Sign in again to continue.'],
    [
      new ApiError({ status: 429, retryAfterSeconds: 1 }),
      'Too many requests. Try again in 1 second.',
    ],
    [
      new ApiError({ status: 429, retryAfterSeconds: 90 }),
      'Too many requests. Try again in 2 minutes.',
    ],
    [new ApiError({ status: 429 }), 'Too many requests. Wait a moment and try again.'],
    [
      new ApiError({ status: 500, requestId: '0b7c3c1e-6a43-4d47' }),
      'Something went wrong on the server (reference 0b7c3c1e). Try again in a moment.',
    ],
  ])('explains %s', (error, message) => {
    expect(describeApiError(error)).toBe(message);
  });

  it('prefers the server explanation for refusals', () => {
    const problem: Problem = {
      type: 'about:blank',
      title: 'Forbidden',
      status: 403,
      detail: 'Demo accounts cannot change their password.',
      instance: '/api/v1/auth/password',
      requestId: 'req-2',
    };
    expect(describeApiError(new ApiError({ status: 403, problem }))).toBe(
      'Demo accounts cannot change their password.',
    );
  });
});

describe('toMovieCardData', () => {
  it('maps a list item to the card seam', () => {
    const movie = makeMovieSummary({ id: 7, inWatchlist: true });
    expect(toMovieCardData(movie)).toEqual({
      id: 7,
      title: 'Blade Runner',
      year: 1982,
      posterUrl: movie.posterUrl,
      genres: ['Science Fiction'],
      ratingAvg: 8.1,
      ratingCount: 12,
      inWatchlist: true,
    });
  });

  it('shows an unrated film as unrated rather than 0', () => {
    expect(
      toMovieCardData(makeMovieSummary({ ratingAvg: 0, ratingCount: 0 })).ratingAvg,
    ).toBeNull();
  });
});
