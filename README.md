# Online compiler

Write C++, JavaScript or Python in the browser and run it in a locked-down Docker container.

For local or trusted use. Containers share the host's kernel, so put stronger isolation in front
of it before letting strangers run code.

## Start

You need [Bun](https://bun.com) and Docker, with Docker running.

```powershell
Copy-Item .env.example .env
bun install
bun run setup   # starts Postgres and Redis, updates the database, builds the runner image
bun run dev     # then open http://localhost:3003
```

After a reboot, run `bun run services` and then `bun run dev`.

## How it works

```
page (3003) --/api--> API (3000) --id--> Redis --id--> worker --> one container per run
                          \____________ Postgres ____________/
```

| Folder | What it does |
|---|---|
| `frontend` | Editor page, and a small server that forwards `/api/*` to the API |
| `backend` | Checks and saves submissions, and queues them |
| `worker` | Takes submissions from the queue and runs them |
| `packages/shared` | Languages, limits and status names used by all three |
| `packages/db` | Database schema, migrations and client |

Run a single worker process. It handles several programs at once (`WORKER_CONCURRENCY`) and puts
unfinished ones back in the queue when it starts.

## Limits

| | |
|---|---|
| Run time / compile time | 5 s / 10 s |
| Memory while running / compiling | 256 MB / 512 MB |
| CPU / processes | 1 / 64 |
| Code, input, each output stream | 64 KB each |
| Submissions | 20 per minute for the whole page |

Programs have no network, run as a normal user, and can write only to a 64 MB temporary folder.
The run time shown includes the time Docker takes to start the program.

## Checks

```powershell
bun run typecheck
bun run lint
bun run test    # needs Postgres, Redis and the runner image (bun run setup)
bun run build
```

Design notes: [docs/superpowers/specs](docs/superpowers/specs/2026-12-17-online-compiler-design.md),
[docs/superpowers/plans](docs/superpowers/plans/2026-12-17-online-compiler.md).
