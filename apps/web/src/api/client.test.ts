import { HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, onSessionExpired, unwrap } from '@/api/client';
import { ApiError, isApiError, parseRetryAfter } from '@/api/error';
import { makePage, makeMovieSummary, testMeta, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { server } from '@/test/server';

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to fail');
}

describe('api client', () => {
  it('calls the API on this origin and returns the data', async () => {
    let url = '';
    server.use(
      mockApi.get('/api/v1/meta', ({ request }) => {
        url = request.url;
        return testMeta;
      }),
    );

    await expect(unwrap(api.GET('/api/v1/meta'))).resolves.toEqual(testMeta);
    expect(url).toBe(`${window.location.origin}/api/v1/meta`);
  });

  it('sends repeated genres and only the parameters given', async () => {
    let search = '';
    server.use(
      mockApi.get('/api/v1/movies', ({ request }) => {
        search = new URL(request.url).search;
        return makePage([makeMovieSummary()]);
      }),
    );

    await unwrap(
      api.GET('/api/v1/movies', {
        params: { query: { genre: ['drama', 'war'], yearFrom: 1990, q: undefined } },
      }),
    );
    expect(search).toBe('?genre=drama&genre=war&yearFrom=1990');
  });

  it('marks unsafe requests for the CSRF check, and only those', async () => {
    const seen: Record<string, string | null> = {};
    server.use(
      mockApi.get('/api/v1/auth/me', ({ request }) => {
        seen.get = request.headers.get('X-Requested-With');
        return { user: null };
      }),
      mockApi.post('/api/v1/auth/logout', ({ request }) => {
        seen.post = request.headers.get('X-Requested-With');
      }),
    );

    await unwrap(api.GET('/api/v1/auth/me'));
    await unwrap(api.POST('/api/v1/auth/logout'));

    expect(seen).toEqual({ get: null, post: 'XMLHttpRequest' });
  });

  it('returns nothing for 204 answers', async () => {
    await expect(unwrap(api.POST('/api/v1/auth/logout'))).resolves.toBeUndefined();
  });

  it('throws an ApiError carrying the problem details', async () => {
    server.use(
      mockApi.post('/api/v1/auth/login', () =>
        problem(400, { errors: [{ path: 'email', message: 'email must be an email' }] }),
      ),
    );

    const error = await caught(
      unwrap(api.POST('/api/v1/auth/login', { body: { email: 'x', password: 'y' } })),
    );

    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({
      status: 400,
      requestId: 'test-request-0001',
      fieldErrors: [{ path: 'email', message: 'email must be an email' }],
    });
  });

  it('reads Retry-After from a 429', async () => {
    server.use(mockApi.post('/api/v1/search/interpret', () => problem(429, { retryAfter: 42 })));

    const error = await caught(
      unwrap(api.POST('/api/v1/search/interpret', { body: { query: 'heist films' } })),
    );

    expect(error).toMatchObject({ status: 429, retryAfterSeconds: 42 });
  });

  it('keeps errors without a problem body', async () => {
    server.use(mockApi.get('/api/v1/meta', () => new HttpResponse('Bad gateway', { status: 502 })));

    const error = await caught(unwrap(api.GET('/api/v1/meta')));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, problem: null });
  });

  it('reports a request that got no answer as status 0', async () => {
    server.use(mockApi.get('/api/v1/meta', () => HttpResponse.error()));

    const error = await caught(unwrap(api.GET('/api/v1/meta')));

    expect(error).toMatchObject({ status: 0, isNetworkError: true });
  });

  it('lets cancellation through unchanged', async () => {
    const controller = new AbortController();
    controller.abort();

    const error = await caught(unwrap(api.GET('/api/v1/meta', { signal: controller.signal })));

    expect(isApiError(error)).toBe(false);
    expect(error).toMatchObject({ name: 'AbortError' });
  });
});

describe('session expiry', () => {
  const listener = vi.fn();
  const unsubscribe = onSessionExpired(listener);
  afterEach(() => listener.mockClear());

  it('tells the app when a request is refused for lack of a session', async () => {
    server.use(mockApi.get('/api/v1/me/watchlist', () => problem(401)));

    await caught(unwrap(api.GET('/api/v1/me/watchlist')));

    expect(listener).toHaveBeenCalledOnce();
  });

  it('does not treat wrong credentials as an expired session', async () => {
    server.use(mockApi.post('/api/v1/auth/login', () => problem(401)));

    await caught(
      unwrap(
        api.POST('/api/v1/auth/login', { body: { email: testUsers.member.email, password: 'x' } }),
      ),
    );

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops after unsubscribing', async () => {
    unsubscribe();
    server.use(mockApi.get('/api/v1/me/watchlist', () => problem(401)));

    await caught(unwrap(api.GET('/api/v1/me/watchlist')));

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    const now = Date.parse('2026-12-18T10:00:00Z');
    expect(parseRetryAfter('30', now)).toBe(30);
    expect(parseRetryAfter('Fri, 18 Dec 2026 10:01:00 GMT', now)).toBe(60);
    expect(parseRetryAfter(null, now)).toBeNull();
    expect(parseRetryAfter('soon', now)).toBeNull();
  });
});
