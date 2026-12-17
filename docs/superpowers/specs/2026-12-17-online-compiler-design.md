# Online compiler: design

Status: approved in conversation on 2026-12-17 (option A).

## Intent

Turn the existing prototype (page → API → Redis queue → worker → Postgres) into an online
compiler that works on this machine for C++, JavaScript and Python, and that can run code
without exposing the host. For local or trusted use.

## Approaches considered

| Option | Trade-off | |
|---|---|---|
| A. New Docker container per run | Isolated, real compilers; needs Docker, adds startup time | **chosen** |
| B. Judge0 / Piston | Less code; replaces most of the worker, outside dependency | |
| C. Run on the host with timeouts | Simplest; still unsafe | |

## Behaviour

- The user picks a language, edits starter code, optionally types program input, and presses
  Run (or Ctrl+Enter). They see a status, output, error output, exit code and run time.
- Statuses: `Processing`, `Success`, `CompileError`, `RuntimeError`, `TimeLimitExceeded`,
  `MemoryLimitExceeded`, `InternalError`.
- Output beyond 64 KB per stream is cut, with a visible note. The program keeps running.

## Sandbox

One container per job: no network, non-root user, all capabilities dropped, read-only
filesystem except a 64 MB temp folder at `/work`, 1 CPU, 64 processes, 256 MB memory while
running. 10 s to compile, 5 s to run. The container is always removed afterwards, and stops by
itself if the worker dies.

Call made while designing: compiling gets 512 MB, because g++ can need more than 256 MB for a
small program that includes a lot of the standard library. The limit drops to 256 MB before the
user's program starts.

## Queue

The queue holds submission ids only; the database is the source of truth. A worker moves an id
to a "processing" list while it runs and removes it when the result is saved. On startup the
worker puts leftover ids back. This assumes one worker process, which runs several jobs at once
(`WORKER_CONCURRENCY`, default 2).

## API

- `POST /submission` `{language, code, input?}` → `202 {id}`; 400 invalid, 413 too large,
  429 over 20 per minute, 503 when the database or queue is unavailable.
- `GET /submission/:id` → `{submission}`; 404 when unknown.
- `GET /health` → 200 or 503 with the state of the database and queue.
- Limits: code 64 KB, input 64 KB.

The page's own server forwards `/api/*` to the API, so the browser needs no CORS or API address.

## Kept

Bun, Express, Redis, Prisma, React, Tailwind, and polling (faster at first, then slower, and it
gives up after 60 s). The `CLAUDE.md` files are corrected to match.

## Out of scope (agreed)

Accounts and saved history, more languages, live interactive terminals, public deployment.
