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

| Job         | When                    | What it proves                                                                                                                                                                                                  |
| ----------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `static`    | PRs, `main`, `v*` tags  | lint, format, shellcheck, action pins, compose admin flag, release notes dry run, typecheck, build, OpenAPI drift check, seed-builder tests                                                                     |
| `test-api`  | PRs, `main`, `v*` tags  | API unit and integration tests on real SQLite files                                                                                                                                                             |
| `test-web`  | PRs, `main`, `v*` tags  | web component tests                                                                                                                                                                                             |
| `container` | PRs, `main`, `v*` tags  | builds linux/amd64, runs it under the production limits, checks it from inside and over HTTP, load-tests it, checks memory and disk after the load, and checks that data survives a restart and a new container |
| `publish`   | push to `main` and `v*` | pushes to GHCR, attests it, pulls it anonymously, runs the container checks and smoke test again                                                                                                                |
| `release`   | `v*` tags               | GitHub Release with the run command, the digest and the previous digest                                                                                                                                         |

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
- Every third-party action is pinned to a full commit SHA, which a tag move cannot change, and
  a static check fails on any that is not
  ([check-action-pins.sh](../../.github/scripts/check-action-pins.sh)). Dependabot proposes
  updates for those pins and the base image digest weekly; npm packages get security updates
  only, because versions are pinned on purpose ([dependabot.yml](../../.github/dependabot.yml)).
- The release notes are rendered and checked on every CI run with sample values
  ([check-release-notes.sh](../../.github/scripts/check-release-notes.sh)): well-formed commands
  pinned by digest, and no secret from the environment in them. A broken template is found
  before the first tag, not on it.
- After a deployment, [verify-deploy.yml](../../.github/workflows/verify-deploy.yml) is run by
  hand. It runs the smoke test from a GitHub runner against the server, over the public
  internet, and can require `/health` to report the released commit. The address comes from
  the workflow input or the repository variable `DEPLOY_URL`, never from the repository.

## Consequences

Good:

- What the server runs is a digest that CI tested, built from a known commit, with a
  verifiable origin. `/health` reports the `gitSha`, so anyone can check it from outside.
- Upgrade and rollback are the same steps with a different digest.
- No credential for the server exists anywhere in the repository or in CI.

Costs:

- The last step is manual and outside our control: the host has to run the command.
- Nothing checks the live server on a schedule. The deployment check is a manual workflow, and
  it needs the server's address set as a repository variable first.
- The browser end-to-end suite ([e2e/README.md](../../e2e/README.md)) runs locally, not in the
  pipeline, and there is no bundle-size gate.
- A new GHCR package is private by default; the owner has to make it public once.
