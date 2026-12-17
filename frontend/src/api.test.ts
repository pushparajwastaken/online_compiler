import { expect, test } from "bun:test";
import { runProgram } from "./api";

const processing = { submission: { id: "1", status: "Processing" } };
const done = { submission: { id: "1", status: "Success", output: "hi" } };

/** Answers requests in order (repeating the last one) and records the waits between them. */
function fakeApi(...answers: [status: number, body: unknown][]) {
  const waits: number[] = [];
  const urls: string[] = [];
  return {
    waits,
    urls,
    tools: {
      fetch: async (url: string) => {
        const [status, body] = answers[Math.min(urls.length, answers.length - 1)] ?? [500, {}];
        urls.push(url);
        return typeof body === "string"
          ? new Response(body, { status })
          : Response.json(body, { status });
      },
      sleep: async (ms: number) => {
        waits.push(ms);
      },
    },
  };
}

const request = { language: "py" as const, code: "print('hi')", input: "" };
const signal = new AbortController().signal;

test("waits for the final result, checking less often over time", async () => {
  const { tools, waits, urls } = fakeApi(
    [202, { id: "1" }],
    [200, processing],
    [200, processing],
    [200, done],
  );
  expect(await runProgram(request, signal, tools)).toMatchObject({ output: "hi" });
  expect(urls).toEqual(["/api/submission", ...Array(3).fill("/api/submission/1")]);
  expect(waits).toEqual([300, 450, 675]);
});

test("gives up after a minute", async () => {
  const { tools, waits } = fakeApi([202, { id: "1" }], [200, processing]);
  expect(runProgram(request, signal, tools)).rejects.toThrow("taking too long");
  await Bun.sleep(10);
  const total = waits.reduce((sum, ms) => sum + ms, 0);
  expect(total).toBeGreaterThanOrEqual(60_000);
  expect(total).toBeLessThan(63_000);
  expect(Math.max(...waits)).toBe(2000);
});

test("shows the API's reason when a run is rejected", async () => {
  const { tools } = fakeApi([429, { error: "Too many runs." }]);
  expect(runProgram(request, signal, tools)).rejects.toThrow("Too many runs.");
});

test("copes with an error page that is not JSON", async () => {
  const { tools } = fakeApi([502, "<html>"]);
  expect(runProgram(request, signal, tools)).rejects.toThrow("502");
});
