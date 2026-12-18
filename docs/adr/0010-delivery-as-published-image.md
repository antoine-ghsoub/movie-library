# 0010. Delivery ends at a published, attested image

Status: Accepted

Date: 2026-12-18

## Context

The challenge brief asks for deployment. The app runs on the reviewer's server, which we cannot
reach: no SSH, no Docker socket, no deploy key. The person who hosts it starts the container
with a command we send. They need to know exactly what they run, how to run it, and how to go
back to the previous version.

## Decision

The pipeline ([ci.yml](../../.github/workflows/ci.yml)) builds, tests and publishes an image, and
stops there.

| Job         | When                    | What it proves                                                                               |
| ----------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| `static`    | PRs, `main`, `v*` tags  | lint, format, shellcheck, typecheck, build, OpenAPI drift check, seed-builder tests          |
| `test-api`  | PRs, `main`, `v*` tags  | API unit and integration tests on real SQLite files                                          |
| `test-web`  | PRs, `main`, `v*` tags  | web component tests                                                                          |
| `container` | PRs, `main`, `v*` tags  | builds linux/amd64, runs it under the production limits, checks it from inside and over HTTP |
| `publish`   | push to `main` and `v*` | pushes to GHCR, attests it, pulls it anonymously and runs the same checks again              |
| `release`   | `v*` tags               | GitHub Release with the run command, the digest and the previous digest                      |

- Tags ([image-metadata](../../.github/actions/image-metadata/action.yml)): `sha-<commit>` and
  `edge` on `main`; `1.2.3`, `1.2` and `latest` on a release tag. The run command always uses
  the digest, never a tag.
- Supply chain: BuildKit provenance (`mode=max`) and an SBOM are attached to the pushed image,
  and `actions/attest` signs a build provenance attestation (Sigstore), stored with the
  repository and in the registry. Anyone can check it with `gh attestation verify`.
- The publish job logs out, pulls the digest with an empty Docker config (as the server will),
  starts it with [compose.yaml](../../compose.yaml) and runs
  [container-checks.sh](../../scripts/container-checks.sh) and [smoke.sh](../../scripts/smoke.sh)
  against it. A private package fails this step with a message saying how to make it public.
- [run-command.sh](../../scripts/run-command.sh) is the single definition of how the server runs
  the container: limits, read-only root, dropped capabilities, user 10001, the `/data` volume,
  log rotation. Secrets are passed by name (`-e AI_API_KEY`), so no value appears in the command.
  The publish summary and the release notes
  ([release-notes.sh](../../.github/scripts/release-notes.sh)) print it with the digest filled
  in. The release notes also carry the previous release's digest and its run command, for
  rollback.
- Dependabot proposes updates for GitHub Actions and the base image digest weekly; npm packages
  get security updates only, because versions are pinned on purpose
  ([dependabot.yml](../../.github/dependabot.yml)).

## Consequences

Good:

- What the server runs is a digest that CI tested, built from a known commit, with a
  verifiable origin. `/health` reports the `gitSha`, so anyone can check it from outside.
- Upgrade and rollback are the same steps with a different digest.
- No credential for the server exists anywhere in the repository or in CI.

Costs:

- The last step is manual and outside our control: the host has to run the command.
- Nothing checks the live server automatically. A scheduled check that `/health` serves the
  released commit was planned and does not exist yet; `smoke.sh` can be run against the server
  by hand.
- The e2e journeys, the load test and the bundle-size gate are not in the pipeline yet. The
  `container` job marks where they go.
- A new GHCR package is private by default; the owner has to make it public once.
