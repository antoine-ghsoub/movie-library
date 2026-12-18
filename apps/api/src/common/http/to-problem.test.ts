import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import Database from 'better-sqlite3';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { ProblemException } from './problem.exception.js';
import { isUniqueViolation, toProblem, violatedCheckConstraint } from './to-problem.js';

const request = { instance: '/api/v1/movies', requestId: 'req-1' };

/** A real SqliteError, produced by violating a constraint in an in-memory database. */
function sqliteError(schema: string, statement: string): Error {
  const db = new Database(':memory:');
  try {
    db.exec(schema);
    db.exec(statement);
  } catch (error) {
    return error as Error;
  } finally {
    db.close();
  }
  throw new Error('expected the statement to fail');
}

const uniqueError = () =>
  sqliteError('CREATE TABLE t (email TEXT UNIQUE)', "INSERT INTO t VALUES ('a'), ('a')");
const primaryKeyError = () =>
  sqliteError('CREATE TABLE t (id INTEGER PRIMARY KEY)', 'INSERT INTO t VALUES (1), (1)');
const checkError = () =>
  sqliteError(
    'CREATE TABLE t (title TEXT, CONSTRAINT t_title_length CHECK (length(title) <= 3))',
    "INSERT INTO t VALUES ('secret title')",
  );
const unnamedCheckError = () =>
  sqliteError('CREATE TABLE t (n INTEGER CHECK (n > 0))', 'INSERT INTO t VALUES (0)');
const notNullError = () =>
  sqliteError('CREATE TABLE t (n INTEGER NOT NULL)', 'INSERT INTO t VALUES (NULL)');

describe('toProblem', () => {
  it('maps a ProblemException with its field errors and type', () => {
    const exception = new ProblemException({
      status: 400,
      detail: 'The request is invalid.',
      type: 'https://example.test/problems/x',
      errors: [{ path: 'directors.0.name', message: 'name must be a string' }],
    });

    expect(toProblem(exception, request)).toEqual({
      type: 'https://example.test/problems/x',
      title: 'Bad Request',
      status: 400,
      detail: 'The request is invalid.',
      instance: '/api/v1/movies',
      requestId: 'req-1',
      errors: [{ path: 'directors.0.name', message: 'name must be a string' }],
    });
  });

  it('uses the message of a Nest exception as detail', () => {
    expect(toProblem(new NotFoundException('Movie not found'), request)).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'Movie not found',
      instance: '/api/v1/movies',
      requestId: 'req-1',
    });
  });

  it('omits detail when the message is only the default status text', () => {
    const problem = toProblem(new ForbiddenException(), request);

    expect(problem).toMatchObject({ status: 403, title: 'Forbidden' });
    expect(problem).not.toHaveProperty('detail');
  });

  it('joins array messages (Nest built-in validation style)', () => {
    const problem = toProblem(new BadRequestException(['a is bad', 'b is bad']), request);

    expect(problem.detail).toBe('a is bad; b is bad');
  });

  it('maps NotImplementedException (contract stubs) to 501', () => {
    expect(toProblem(new NotImplementedException(), request)).toMatchObject({
      status: 501,
      title: 'Not Implemented',
    });
  });

  it('maps the throttler exception to 429 with a friendly detail', () => {
    expect(toProblem(new ThrottlerException(), request)).toMatchObject({
      status: 429,
      title: 'Too Many Requests',
      detail: expect.stringContaining('Retry-After'),
    });
  });

  it('maps SQLite UNIQUE and PRIMARY KEY violations to 409 without leaking SQL', () => {
    for (const error of [uniqueError(), primaryKeyError()]) {
      const problem = toProblem(error, request);

      expect(problem).toMatchObject({ status: 409, title: 'Conflict' });
      expect(JSON.stringify(problem)).not.toMatch(/UNIQUE|PRIMARY|INSERT|email/);
    }
  });

  it('finds the SQLite error inside a DrizzleQueryError', () => {
    const wrapped = new DrizzleQueryError('insert into "t" values (?)', ['a'], uniqueError());

    expect(isUniqueViolation(wrapped)).toBe(true);
    expect(toProblem(wrapped, request).status).toBe(409);
  });

  it('maps an SQLite CHECK violation to a 400 with a generic detail', () => {
    for (const error of [checkError(), new DrizzleQueryError('insert', [], checkError())]) {
      const problem = toProblem(error, request);

      expect(problem).toEqual({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'The request does not satisfy a data constraint.',
        instance: '/api/v1/movies',
        requestId: 'req-1',
      });
      expect(JSON.stringify(problem)).not.toMatch(/CHECK|t_title_length|secret|INSERT/);
    }
  });

  it('names the violated CHECK constraint for the log, and nothing else', () => {
    expect(violatedCheckConstraint(checkError())).toBe('t_title_length');
    expect(violatedCheckConstraint(new DrizzleQueryError('insert', [], checkError()))).toBe(
      't_title_length',
    );
    expect(violatedCheckConstraint(unnamedCheckError())).toBe('n > 0');
    expect(violatedCheckConstraint(uniqueError())).toBeUndefined();
    expect(violatedCheckConstraint(new Error('CHECK constraint failed: fake'))).toBeUndefined();
  });

  it('turns other database errors and unknown values into an opaque 500', () => {
    for (const error of [notNullError(), new Error('secret path /data/app.db'), 'a string', null]) {
      const problem = toProblem(error, request);

      expect(problem).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        detail: expect.any(String),
        instance: '/api/v1/movies',
        requestId: 'req-1',
      });
      expect(problem.detail).not.toMatch(/secret|CHECK|app\.db/);
    }
  });

  it('keeps a Nest ConflictException message', () => {
    expect(
      toProblem(new ConflictException('You already reviewed this movie'), request),
    ).toMatchObject({ status: 409, detail: 'You already reviewed this movie' });
  });
});
