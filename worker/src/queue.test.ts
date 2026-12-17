import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { createClient } from "redis";
import { createQueue } from "./queue";

// Needs Redis (`bun run services`). Uses its own keys, so it never touches real submissions.
const client = createClient({ url: process.env.REDIS_URL });
const KEY = "test:queue";
const queue = createQueue(client, KEY);

beforeAll(async () => {
  await client.connect();
});
beforeEach(async () => {
  await client.del([KEY, `${KEY}:processing`]);
});
afterAll(async () => {
  await client.del([KEY, `${KEY}:processing`]);
  client.destroy();
});

test("ids are claimed in the order they were added", async () => {
  await client.lPush(KEY, "a");
  await client.lPush(KEY, "b");
  expect(await queue.claim(1)).toBe("a");
  expect(await queue.claim(1)).toBe("b");
});

test("claiming from an empty queue returns null", async () => {
  expect(await queue.claim(0.1)).toBeNull();
});

test("unfinished ids are put back in order, ahead of newer ones", async () => {
  for (const id of ["a", "b", "c"]) await client.lPush(KEY, id);
  await queue.claim(1);
  await queue.claim(1);

  expect(await queue.recover()).toBe(2);
  expect(await queue.claim(1)).toBe("a");
  expect(await queue.claim(1)).toBe("b");
  expect(await queue.claim(1)).toBe("c");
});

test("finished ids are not recovered", async () => {
  await client.lPush(KEY, "a");
  await queue.claim(1);
  await queue.ack("a");
  expect(await queue.recover()).toBe(0);
});
