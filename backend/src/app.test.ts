import { afterEach, expect, mock, test } from "bun:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "./app";

const ID = "3f0c1f9e-6a56-4b8e-9d2c-0d7f4c1f2a11";
const stored = {
  id: ID,
  language: "py",
  status: "Success" as const,
  output: "1\n",
  errorOutput: "",
  exitCode: 0,
  timeMs: 5,
};

let server: Server | undefined;
afterEach(() => server?.close());

async function start(overrides = {}) {
  const deps = {
    create: mock(async () => ID),
    find: mock(async (id: string) => (id === ID ? stored : null)),
    markFailed: mock(async () => {}),
    enqueue: mock(async () => {}),
    pingDatabase: mock(async () => {}),
    pingQueue: mock(async () => {}),
    ...overrides,
  };
  server = createApp(deps).listen(0, "127.0.0.1");
  await new Promise((resolve) => server?.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown) =>
    fetch(`${url}/submission`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { deps, url, post };
}

const down = mock(async () => {
  throw new Error("secret connection details");
});

test("accepts a submission, then queues it", async () => {
  const { deps, post } = await start();
  const response = await post({ language: "py", code: "print(1)", input: "x" });
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ id: ID });
  expect(deps.create).toHaveBeenCalledWith({ language: "py", code: "print(1)", input: "x" });
  expect(deps.enqueue).toHaveBeenCalledWith(ID);
});

test("rejects invalid submissions with a reason", async () => {
  const { deps, post } = await start();
  const invalid = [
    "{not json",
    {},
    { language: "cobol", code: "x" },
    { language: "py" },
    { language: "py", code: 5 },
    { language: "py", code: "   " },
    { language: "py", code: "a\0b" },
    { language: "py", code: "x", input: 5 },
    { language: "py", code: "x", input: "a\0b" },
  ];
  for (const body of invalid) {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
  }
  expect(deps.create).not.toHaveBeenCalled();
});

test("limits code and input by bytes, not characters", async () => {
  const { post } = await start();
  expect((await post({ language: "py", code: "x".repeat(65_536) })).status).toBe(202);
  expect((await post({ language: "py", code: "é".repeat(40_000) })).status).toBe(413);
  expect((await post({ language: "py", code: "x", input: "x".repeat(65_537) })).status).toBe(413);
  expect((await post({ language: "py", code: "x".repeat(2_000_000) })).status).toBe(413);
});

test("allows 20 submissions a minute, without limiting reads", async () => {
  const { post, url } = await start();
  for (let i = 0; i < 20; i++) {
    expect((await post({ language: "py", code: "1" })).status).toBe(202);
  }
  expect((await post({ language: "py", code: "1" })).status).toBe(429);
  expect((await fetch(`${url}/submission/${ID}`)).status).toBe(200);
});

test("returns a submission, or 404 when there is none", async () => {
  const { url } = await start();
  const found = await fetch(`${url}/submission/${ID}`);
  expect(await found.json()).toEqual({ submission: stored });
  for (const id of ["nope", "%00", ID.replace("3", "4")]) {
    expect((await fetch(`${url}/submission/${id}`)).status).toBe(404);
  }
});

test("a queue failure marks the submission as failed and returns 503", async () => {
  const { deps, post } = await start({ enqueue: down });
  expect((await post({ language: "py", code: "1" })).status).toBe(503);
  expect(deps.markFailed).toHaveBeenCalledWith(ID);
});

test("a database failure returns 503 without leaking details", async () => {
  const { post, url } = await start({ create: down, find: down });
  const response = await post({ language: "py", code: "1" });
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("secret");
  expect((await fetch(`${url}/submission/${ID}`)).status).toBe(503);
});

test("health reports each service", async () => {
  const { url } = await start({ pingQueue: down });
  const response = await fetch(`${url}/health`);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ database: "ok", queue: "unavailable" });
});
