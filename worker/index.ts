import { createPrisma } from "@compiler/db";
import { createClient } from "redis";
import { docker } from "./src/docker";
import { processSubmission } from "./src/processor";
import { createQueue } from "./src/queue";
import { execute, RUNNER_IMAGE } from "./src/sandbox";

const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);
if (!Number.isInteger(concurrency) || concurrency < 1) {
  throw new Error("WORKER_CONCURRENCY must be a whole number of at least 1.");
}

const image = await docker(["image", "inspect", RUNNER_IMAGE]);
if (image.exitCode !== 0) {
  console.error("Docker is not running, or the runner image is missing (bun run runner:build).");
  process.exit(1);
}

const prisma = createPrisma();
const deps = {
  find: (id: string) => prisma.submissions.findUnique({ where: { id } }),
  save: async (id: string, result: Awaited<ReturnType<typeof execute>>) => {
    await prisma.submissions.update({ where: { id }, data: result });
  },
  execute,
};

/** The client reconnects by itself; without this listener a lost connection ends the process. */
async function connect() {
  const client = createClient({ url: process.env.REDIS_URL });
  client.on("error", (error) => console.error("Redis:", error.message || error.code));
  await client.connect();
  return client;
}

const pause = () => Bun.sleep(1000);

async function consume(): Promise<never> {
  const queue = createQueue(await connect());
  for (;;) {
    const id = await queue.claim(5).catch(async (error) => {
      console.error("Could not read the queue:", error.message);
      await pause();
      return null;
    });
    if (!id) continue;

    for (;;) {
      try {
        await processSubmission(id, deps);
        await queue.ack(id);
        console.log(`Finished ${id}`);
        break;
      } catch (error) {
        console.error(`Could not finish ${id}, retrying:`, error);
        await pause();
      }
    }
  }
}

const startupClient = await connect();
const recovered = await createQueue(startupClient).recover();
startupClient.destroy();
if (recovered > 0) console.log(`Put ${recovered} unfinished submission(s) back in the queue.`);

console.log(`Worker ready, running up to ${concurrency} program(s) at once.`);
await Promise.all(Array.from({ length: concurrency }, consume));
