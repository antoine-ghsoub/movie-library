import type { paths } from '@movielib/api-client';
import { http, HttpResponse, type HttpHandler } from 'msw';
import type { Problem, ProblemFieldError } from '@/api/types';

/**
 * Typed MSW handlers for the API: the path, the path parameters, the request body and the
 * returned body are all checked against the OpenAPI contract.
 *
 *   server.use(
 *     mockApi.get('/api/v1/movies/{id}', ({ params }) => makeMovieDetail({ id: Number(params.id) })),
 *     mockApi.post('/api/v1/movies', ({ body }) => makeMovieDetail({ title: body.title }), {
 *       status: 201,
 *     }),
 *     mockApi.put('/api/v1/me/watchlist/{movieId}', () => undefined), // 204
 *     mockApi.post('/api/v1/auth/login', () => problem(401, { detail: 'Wrong email or password.' })),
 *   );
 *
 * Return the success body (sent as JSON with the endpoint's success status), nothing for a 204,
 * or any Response, e.g. `problem(...)` or `HttpResponse.error()` for a network failure. The
 * status option is required when the endpoint's success status is not 200 or 204.
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type MaybePromise<T> = T | Promise<T>;

type PathsWith<M extends Method> = {
  [P in keyof paths]: [NonNullable<paths[P][M]>] extends [never] ? never : P;
}[keyof paths];

type Operation<P extends keyof paths, M extends Method> = NonNullable<paths[P][M]>;
type Responses<O> = O extends { responses: infer R } ? R : never;
type SuccessStatus<O> = Extract<keyof Responses<O>, 200 | 201 | 202 | 204>;
type JsonContent<R> = R extends { content: { 'application/json': infer B } } ? B : undefined;
type SuccessBody<O> = JsonContent<Responses<O>[SuccessStatus<O>]>;
type RequestBody<O> = O extends { requestBody?: { content: { 'application/json': infer B } } }
  ? B
  : undefined;
type PathParams<O> = O extends { parameters: { path: infer PP } }
  ? PP extends Record<string, unknown>
    ? { [K in keyof PP]: string }
    : Record<string, never>
  : Record<string, never>;

export interface ApiResolverInfo<O> {
  request: Request;
  /** Path parameters as strings, e.g. `{ id: '42' }`. */
  params: PathParams<O>;
  /** The query string, e.g. `query.getAll('genre')`. */
  query: URLSearchParams;
  /** The parsed JSON body, for methods that send one. */
  body: RequestBody<O>;
}

type Resolver<O> = (
  info: ApiResolverInfo<O>,
) => MaybePromise<SuccessBody<O> | Response | (undefined extends SuccessBody<O> ? void : never)>;

interface BaseOptions {
  /** Answer only the first matching request (MSW's `once`). */
  once?: boolean;
}
type Options<O> = BaseOptions &
  (200 extends SuccessStatus<O>
    ? { status?: SuccessStatus<O> }
    : 204 extends SuccessStatus<O>
      ? { status?: SuccessStatus<O> }
      : { status: SuccessStatus<O> });
type OptionsArg<O> =
  200 extends SuccessStatus<O>
    ? [options?: Options<O>]
    : 204 extends SuccessStatus<O>
      ? [options?: Options<O>]
      : [options: Options<O>];

/** The MSW URL pattern for an API path: `/api/v1/movies/{id}` matches any id on this origin. */
export function apiUrl(path: string): string {
  return `${window.location.origin}${path.replace(/\{(\w+)\}/g, ':$1')}`;
}

function handler<M extends Method>(method: M) {
  return <P extends PathsWith<M>>(
    path: P,
    resolver: Resolver<Operation<P, M>>,
    ...[options]: OptionsArg<Operation<P, M>>
  ): HttpHandler =>
    http[method](
      apiUrl(path),
      async ({ request, params }) => {
        const text = method === 'get' ? '' : await request.clone().text();
        const result = await resolver({
          request,
          params: params as PathParams<Operation<P, M>>,
          query: new URL(request.url).searchParams,
          body: (text ? JSON.parse(text) : undefined) as RequestBody<Operation<P, M>>,
        });
        if (result instanceof Response) return result;
        if (result === undefined) return new HttpResponse(null, { status: 204 });
        return HttpResponse.json(result as object, {
          status: (options?.status as number | undefined) ?? 200,
        });
      },
      { once: options?.once ?? false },
    );
}

export const mockApi = {
  get: handler('get'),
  post: handler('post'),
  put: handler('put'),
  patch: handler('patch'),
  delete: handler('delete'),
};

const STATUS_TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

/**
 * An error answer shaped like the API's (problem+json, with a request id):
 *
 *   problem(400, { errors: [{ path: 'title', message: 'title should not be empty' }] })
 *   problem(429, { retryAfter: 30 })
 */
export function problem(
  status: number,
  init: {
    title?: string;
    detail?: string;
    errors?: ProblemFieldError[];
    /** Seconds, sent as the Retry-After header. */
    retryAfter?: number;
  } = {},
): HttpResponse<string> {
  const body: Problem = {
    type: 'about:blank',
    title: init.title ?? STATUS_TITLES[status] ?? 'Error',
    status,
    instance: '/api/v1/test',
    requestId: 'test-request-0001',
    ...(init.detail !== undefined && { detail: init.detail }),
    ...(init.errors !== undefined && { errors: init.errors }),
  };
  const headers = new Headers({
    'Content-Type': 'application/problem+json',
    'X-Request-Id': body.requestId,
  });
  if (init.retryAfter !== undefined) headers.set('Retry-After', String(init.retryAfter));
  return new HttpResponse(JSON.stringify(body), { status, headers });
}
