import type { Language, SubmissionView } from "@compiler/shared";

const FIRST_WAIT_MS = 300;
const LONGEST_WAIT_MS = 2000;
const GIVE_UP_AFTER_MS = 60_000;

interface Tools {
  fetch(url: string, init: RequestInit): Promise<Response>;
  sleep(ms: number): Promise<unknown>;
}

const browserTools: Tools = {
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(body?.error ?? `The server answered with an error (${response.status}).`);
  }
  return body;
}

/** Submits a program and waits for its result. Throws an Error whose message can be shown. */
export async function runProgram(
  request: { language: Language; code: string; input: string },
  signal: AbortSignal,
  { fetch, sleep }: Tools = browserTools,
): Promise<SubmissionView> {
  const { id } = await readJson<{ id: string }>(
    await fetch("/api/submission", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal,
    }),
  );

  let wait = FIRST_WAIT_MS;
  for (let waited = 0; waited < GIVE_UP_AFTER_MS; ) {
    await sleep(wait);
    waited += wait;
    wait = Math.min(wait * 1.5, LONGEST_WAIT_MS);

    const { submission } = await readJson<{ submission: SubmissionView }>(
      await fetch(`/api/submission/${id}`, { signal }),
    );
    if (submission.status !== "Processing") return submission;
  }
  throw new Error("This is taking too long. Check that the worker is running, then try again.");
}
