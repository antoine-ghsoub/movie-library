# 0009. Seed from a committed snapshot, with synthetic ratings

Status: Accepted

Date: 2026-12-18

## Context

The challenge brief asks for at least 200 seeded records. The container has no outbound internet
except the AI endpoint, so nothing may be fetched at start or at runtime. No API key may be
needed by anyone who builds or runs the image. The public sources have facts and summaries but
no ratings or reviews, and sorting or filtering by rating on an unrated catalog shows nothing.
The demo also needs accounts for each role, and an admin login on a public HTTP port must not be
public.

## Decision

Snapshot:

- [tools/build-seed](../../tools/build-seed/README.md) runs once on a developer machine. It takes
  facts from Wikidata (CC0) and the first paragraph of the English Wikipedia article (CC BY-SA
  4.0), and writes [apps/api/seed/movies.json](../../apps/api/seed/movies.json): 500 films,
  chosen under quotas per decade, an English-language cap of 70%, at most 6 films per director
  and at least 10 per genre. Its rules have unit tests run by `pnpm test`.
- Posters are stored as URLs on Wikimedia and loaded by the visitor's browser. No image is
  downloaded into the repository or the image. Each movie keeps its Wikipedia URL for
  attribution, and `POSTERS=generated` switches the whole app to drawn posters.
- The app reads only that file ([seed-snapshot.ts](../../apps/api/src/seed/seed-snapshot.ts)),
  validates it with zod, and derives a version from its date, count and a SHA-256 of its bytes.

Seeding ([seed.service.ts](../../apps/api/src/seed/seed.service.ts)) runs at every start unless
`SEED_ON_START=false`, in one transaction:

- If the snapshot version is not recorded in `app_meta`, the movies missing by `wikidata_id` are
  inserted with their people, credits and genres. Existing rows are never changed, so editors'
  changes and deletions survive restarts and new snapshots.
- Synthetic activity ([synthetic-activity.ts](../../apps/api/src/seed/synthetic-activity.ts)):
  30 critic accounts in the reserved `demo.local` domain, disabled, with the argon2 hash of a
  random secret that is thrown away, so nobody can sign in as them. Each film gets 3 to 25 ratings and the 40 most
  popular get one or two short sample reviews. A small PRNG seeded from the Wikidata id makes the
  output identical on every run. The first seed inserts 500 movies, 3,248 people, 5,315 ratings
  and 56 reviews. Filling in the rating aggregates leaves each film's `updated_at` alone, so
  no seeded film looks edited. The code and the About page say these are synthetic.
- Demo accounts ([demo-accounts.ts](../../apps/api/src/seed/demo-accounts.ts)):
  `member@demo.local` and `editor@demo.local` with public passwords, listed by `GET /meta` so the
  login page can offer them. They are created once, and their password cannot be changed.
  Nobody can register an address in `demo.local`.
- Admin `admin@demo.local`: the password comes from `ADMIN_PASSWORD` (12 to 128 characters).
  If it is set and no longer matches, the next start updates the hash and ends the admin's
  sessions. If it is not set when the account is first created, a random 24-character password
  is generated and written once, as a warning, to the container log. No admin password is in the
  repository or the image. `ADMIN_PASSWORD_PUBLIC=true` adds the admin to `GET /meta`. Only
  local compose sets it, and only when no `ADMIN_PASSWORD` is passed: compose then gives the
  admin a documented local review password. With an operator's own password, compose defaults
  the flag to `false` (two env files in [scripts/compose-env](../../scripts/compose-env),
  chosen by whether `ADMIN_PASSWORD` is set). A CI check renders `compose.yaml` and
  confirms the flag's value in each case
  ([check-compose-admin.sh](../../.github/scripts/check-compose-admin.sh)). The production
  command never sets the flag.

## Consequences

Good:

- Start-up needs no network and no key. The first seed takes under a second on a development
  machine; later starts only check the version.
- Builds are reproducible: the same file gives the same catalog, ratings and reviews.
- An admin can reset the demo data (`POST /api/v1/admin/reset-demo`), which reapplies the same
  snapshot.

Costs:

- The catalog is frozen at the snapshot date. A new one needs a rebuild (about 45 to 60 minutes
  from an empty cache) and a new image.
- Ratings are invented. They make sorting and filters work; they are not opinions.
- Wikimedia does not promise stable poster URLs. A broken one falls back to a drawn poster.
- Most posters are non-free files used on a fair-use basis for a non-commercial demo; the
  licence of each is recorded (`free` or `non-free`).
- If the generated admin password is lost and `ADMIN_PASSWORD` was never set, the only way back
  is to set it and recreate the container.
