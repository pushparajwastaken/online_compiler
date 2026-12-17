/** Runs the API, the worker and the page together. Ctrl+C stops all of them. */
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

if (!process.env.DATABASE_URL || !process.env.REDIS_URL) {
  console.error("DATABASE_URL or REDIS_URL is missing. Copy .env.example to .env first.");
  process.exit(1);
}

const bun = process.execPath;
// All run from the root, because Bun only watches files below its working directory.
const commands: Record<string, string[]> = {
  styles: ["run", "--cwd", "frontend", "css", "--watch=always"],
  api: ["--watch", "backend/index.ts"],
  worker: ["--watch", "worker/index.ts"],
  page: ["--hot", "frontend/src/index.ts"],
};

// The page's server needs the stylesheet to exist before it starts.
const firstCss = Bun.spawnSync([bun, "run", "--cwd", "frontend", "css"], {
  cwd: root,
  stdio: ["ignore", "ignore", "inherit"],
});
if (firstCss.exitCode !== 0) process.exit(1);

const children = Object.entries(commands).map(([name, args]) => ({
  name,
  process: Bun.spawn([bun, ...args], {
    cwd: root,
    stdio: ["ignore", "inherit", "inherit"],
  }),
}));

let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.process.kill();
  process.exit(code);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const first = await Promise.race(
  children.map(async (child) => ({ name: child.name, code: await child.process.exited })),
);
console.error(`${first.name} stopped (exit code ${first.code}); stopping the others.`);
stop(1);
