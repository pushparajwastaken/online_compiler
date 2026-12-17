# Online Compiler Implementation Plan

> Executed inline, task by task (superpowers:executing-plans).

**Goal:** A working local online compiler for C++, JavaScript and Python with sandboxed runs.

**Architecture:** A Bun workspace with `frontend`, `backend`, `worker`, `packages/shared`
(languages, limits, status types) and `packages/db` (Prisma schema and client). The worker runs on
the host and drives the Docker CLI.

**Spec:** `docs/superpowers/specs/2026-12-17-online-compiler-design.md`

## Global constraints

- No git commits; the user commits.
- Limits: run 5 s, compile 10 s, 256 MB run / 512 MB compile, 1 CPU, 64 processes, 64 KB per
  output stream, 64 KB code, 64 KB input.
- Language ids stay `cpp`, `js`, `py`.

## Review focus

- NUL bytes in program output: Postgres text rejects them, so strip before saving (Task 2).
- NUL bytes in submitted code or input: return 400 (Task 4).
- Program exits without reading its input: still `Success` (Task 2).
- Non-ASCII output split across chunks: decoded correctly (Task 2).
- Language switched after editing: each language keeps its own draft (Task 5).

### Task 1: Foundation
- Create root `package.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `README.md`,
  `eslint.config.js`, `scripts/dev.ts`, `packages/shared`, `packages/db`.
- Migration: rename `Failure` to `RuntimeError`, add the other statuses, the `Processing` default,
  and columns `input`, `errorOutput`, `exitCode`, `timeMs`, `createdAt`.
- Replace `bun-plugin-tailwind` with the Tailwind CLI; delete template leftovers.
- [x] `bun run typecheck` passes, migration applies, `prisma migrate diff` reports no drift.

### Task 2: Sandbox
- `worker/Dockerfile.runner`, `worker/src/{docker,languages,sandbox}.ts`
- Produces: `execute(job: {language, code, input}): Promise<RunResult>` where
  `RunResult = {status, output, errorOutput, exitCode, timeMs}`
- [x] Tests: hello world and input in each language, compile error, runtime error, infinite loop,
  memory hog, fork bomb, large output, NUL bytes, unread input, no network, read-only
  filesystem, non-root, no leftover containers.

### Task 3: Worker
- `worker/src/{queue,processor}.ts`, `worker/index.ts`
- Produces: `createQueue(client, prefix?)` with `claim`, `ack`, `recover`;
  `processSubmission(id, deps)`
- [x] Tests: unfinished ids are recovered, finished ones are skipped, a sandbox failure saves
  `InternalError`, a database failure leaves the job for retry.

### Task 4: API
- `backend/src/app.ts` exporting `createApp(deps)`, `backend/index.ts`
- [x] Tests: every status code in the spec, plus NUL bytes and malformed JSON.

### Task 5: Page
- `frontend/src/{App.tsx,api.ts,templates.ts}`, `frontend/src/index.ts` with the `/api/*` proxy
- [x] Tests for polling: stops on a final status, backs off, gives up after 60 s, reports errors.

### Task 6: Verification
- [x] Type check → lint → tests → build → browser run in all three languages.
