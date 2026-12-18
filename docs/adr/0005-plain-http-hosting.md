# 0005. Running on a plain-HTTP origin

Status: Accepted

Date: 2026-12-18

## Context

The reviewer's server publishes the container on port 4100 over plain HTTP, on a public address,
with no domain and no TLS. That has three effects:

- Passwords and session cookies travel in clear text.
- A cookie marked `Secure` is never sent back, and `__Host-` cookies are refused.
- The page is not a secure context, so browsers disable some APIs (`crypto.randomUUID`, the
  clipboard API, service workers) and ignore some headers (COOP, Origin-Agent-Cluster, HSTS).

## Decision

Cookie ([session-cookie.ts](../../apps/api/src/common/auth/session-cookie.ts)): `sid`, HttpOnly,
`SameSite=Strict`, `Path=/`, 7 days. With `COOKIE_SECURE=true`, for a deployment behind HTTPS,
it becomes `__Host-sid` and gets `Secure`.

CSRF ([csrf.guard.ts](../../apps/api/src/common/auth/csrf.guard.ts)), on every POST, PUT, PATCH
and DELETE, public routes included (login CSRF):

1. The API sends no CORS headers, so another site's page cannot make the browser send a custom
   header to it.
2. The request must carry `X-Requested-With: XMLHttpRequest`. An HTML form cannot set it.
3. When the browser sends `Origin`, its host must equal the request's host.

`SameSite=Strict` already keeps the cookie off cross-site requests; the header check does not
depend on it. The SPA's API client adds the header to every unsafe request
([client.ts](../../apps/web/src/api/client.ts)).

Headers ([security-headers.ts](../../apps/api/src/platform/security-headers.ts), helmet):

- CSP with `script-src 'self'`: no inline script anywhere. The theme is set before the first
  paint by an external file, [theme-init.js](../../apps/web/public/theme-init.js), instead of an
  inline script. `style-src` allows `'unsafe-inline'` for React and Radix inline styles.
  `img-src` allows `'self'`, `data:` and the two Wikimedia hosts the posters come from
  (`upload.wikimedia.org`, `thumb.wikimedia.org`). The API accepts poster URLs only on those
  hosts ([domain.ts](../../apps/api/src/common/domain.ts)), so the public editor account cannot
  plant an image on another host that logs every visitor.
- `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Resource-Policy: same-origin`.
- `Cache-Control: no-store` on every response under `/api`, errors included
  ([app.setup.ts](../../apps/api/src/app.setup.ts)): answers depend on the session, and no
  browser or proxy on the way may keep them.
- No HSTS, COOP or Origin-Agent-Cluster on HTTP: browsers ignore them there and warn in the
  console. HSTS (this host only) and `upgrade-insecure-requests` are added when
  `COOKIE_SECURE=true`.

Front end: no secure-context APIs. For example, the sign-out flow builds its one-off marker from
`Date.now()` and `Math.random()` instead of `crypto.randomUUID`
([session.ts](../../apps/web/src/features/auth/session.ts)).

Users: the sign-in and sign-up pages show a permanent notice, which cannot be dismissed, that
the demo runs over plain HTTP and that only a demo or throwaway password should be used
([HttpNotice.tsx](../../apps/web/src/components/feedback/HttpNotice.tsx)). The member and editor
logins are public demo accounts. The admin password is not public on the server (see
[ADR 0009](0009-seed-from-snapshot.md)).

## Consequences

Good:

- CSRF protection does not depend on a token, a secret or a secure context.
- The same image works behind HTTPS by setting one variable.
- The CSP blocks injected inline scripts even though the connection is not encrypted.

Costs:

- Anyone on the network path can read or change traffic, including the session cookie. The
  notice, the public demo accounts and a catalog of demo data limit the damage; they do not
  remove it.
- `X-Requested-With` must be sent by every non-browser client too (curl examples include it).
- Browsers flag the login form as "not secure".
- End-to-end tests must target a non-localhost address, because browsers treat `localhost` as a
  secure context and would hide differences. The Playwright suite
  ([e2e/README.md](../../e2e/README.md)) opens the app under a test host name for that reason.
