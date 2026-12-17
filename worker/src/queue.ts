import { QUEUE_KEY } from "@compiler/shared";

type End = "LEFT" | "RIGHT";

/** The Redis commands the queue uses. */
interface RedisLists {
  blMove(from: string, to: string, take: End, put: End, timeout: number): Promise<string | null>;
  lMove(from: string, to: string, take: End, put: End): Promise<string | null>;
  lRem(key: string, count: number, value: string): Promise<number>;
}

/**
 * Ids move to a "processing" list while they run, so a crash cannot lose them.
 * `claim` blocks its connection: give each consumer its own client.
 */
export function createQueue(client: RedisLists, key = QUEUE_KEY) {
  const processingKey = `${key}:processing`;
  return {
    claim(timeoutSeconds: number): Promise<string | null> {
      return client.blMove(key, processingKey, "RIGHT", "LEFT", timeoutSeconds);
    },

    async ack(id: string): Promise<void> {
      await client.lRem(processingKey, 0, id);
    },

    /** Only safe at startup, and with one worker process: it takes back every claimed id. */
    async recover(): Promise<number> {
      let count = 0;
      while (await client.lMove(processingKey, key, "LEFT", "RIGHT")) count++;
      return count;
    },
  };
}
