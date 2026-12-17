import { createPrisma } from "@compiler/db";
import { QUEUE_KEY } from "@compiler/shared";
import { createClient } from "redis";
import { createApp } from "./src/app";

const prisma = createPrisma();

// Without the offline queue, requests fail at once while Redis is down instead of hanging.
const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
redis.on("error", (error) => console.error("Redis:", error.message || error.code));
redis.connect().catch((error) => console.error("Redis:", error.message));

const app = createApp({
  async create(submission) {
    const { id } = await prisma.submissions.create({ data: submission, select: { id: true } });
    return id;
  },
  find: (id) =>
    prisma.submissions.findUnique({
      where: { id },
      select: {
        id: true,
        language: true,
        status: true,
        output: true,
        errorOutput: true,
        exitCode: true,
        timeMs: true,
      },
    }),
  async markFailed(id) {
    await prisma.submissions.update({
      where: { id },
      data: { status: "InternalError", errorOutput: "The program could not be queued." },
    });
  },
  async enqueue(id) {
    await redis.lPush(QUEUE_KEY, id);
  },
  async pingDatabase() {
    await prisma.$queryRaw`SELECT 1`;
  },
  async pingQueue() {
    await redis.ping();
  },
});

const port = Number(process.env.BACKEND_PORT ?? 3000);
app.listen(port, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`API ready on http://127.0.0.1:${port}`);
});
