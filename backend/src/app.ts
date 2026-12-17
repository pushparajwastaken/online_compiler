import {
  isLanguage,
  LANGUAGES,
  type Language,
  MAX_CODE_BYTES,
  MAX_INPUT_BYTES,
  type SubmissionView,
} from "@compiler/shared";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface NewSubmission {
  language: Language;
  code: string;
  input: string;
}

export interface AppDeps {
  create(submission: NewSubmission): Promise<string>;
  find(id: string): Promise<SubmissionView | null>;
  /** Called when a saved submission could not be queued, so it does not look like it is running. */
  markFailed(id: string): Promise<void>;
  enqueue(id: string): Promise<void>;
  pingDatabase(): Promise<void>;
  pingQueue(): Promise<void>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function checkText(name: string, value: unknown, maxBytes: number): string {
  if (typeof value !== "string") throw new HttpError(400, `${name} must be text.`);
  if (value.includes("\0")) throw new HttpError(400, `${name} must not contain NUL characters.`);
  if (Buffer.byteLength(value) > maxBytes) {
    throw new HttpError(413, `${name} is larger than ${maxBytes / 1024} KB.`);
  }
  return value;
}

function parseSubmission(body: unknown): NewSubmission {
  const { language, code, input = "" } = (body ?? {}) as Record<string, unknown>;
  if (!isLanguage(language)) {
    throw new HttpError(400, `Language must be one of: ${LANGUAGES.join(", ")}.`);
  }
  const submission = {
    language,
    code: checkText("Code", code, MAX_CODE_BYTES),
    input: checkText("Input", input, MAX_INPUT_BYTES),
  };
  if (!submission.code.trim()) throw new HttpError(400, "Code is empty.");
  return submission;
}

const state = (check: Promise<void>) =>
  check.then(
    () => "ok",
    () => "unavailable",
  );

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable("x-powered-by");

  const submissionLimit = rateLimit({
    windowMs: 60_000,
    limit: 20,
    message: { error: "Too many runs. Wait a minute and try again." },
  });

  // Larger than the code and input limits together, because JSON escaping adds characters.
  app.post("/submission", submissionLimit, express.json({ limit: "1mb" }), async (req, res) => {
    const id = await deps.create(parseSubmission(req.body));
    try {
      await deps.enqueue(id);
    } catch (error) {
      await deps.markFailed(id);
      throw error;
    }
    res.status(202).json({ id });
  });

  app.get("/submission/:id", async (req, res) => {
    const submission = UUID.test(req.params.id) ? await deps.find(req.params.id) : null;
    if (!submission) throw new HttpError(404, "Submission not found.");
    res.json({ submission });
  });

  app.get("/health", async (_req, res) => {
    const [database, queue] = await Promise.all([
      state(deps.pingDatabase()),
      state(deps.pingQueue()),
    ]);
    res.status(database === "ok" && queue === "ok" ? 200 : 503).json({ database, queue });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  // Express recognises error handlers by their four parameters.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    const status = (error as { status?: number })?.status;
    if (status === 413) {
      res.status(413).json({ error: "The request is too large." });
    } else if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: "The request is not valid." });
    } else {
      console.error(error);
      res.status(503).json({ error: "The service is unavailable. Try again shortly." });
    }
  });

  return app;
}
