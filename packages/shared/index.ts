/** Contract shared by the page, the API and the worker. Keep it free of dependencies. */

export const LANGUAGES = ["cpp", "js", "py"] as const;
export type Language = (typeof LANGUAGES)[number];

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.includes(value as Language);
}

export type Status =
  | "Processing"
  | "Success"
  | "CompileError"
  | "RuntimeError"
  | "TimeLimitExceeded"
  | "MemoryLimitExceeded"
  | "InternalError";

/** Both limits are measured in UTF-8 bytes. */
export const MAX_CODE_BYTES = 64 * 1024;
export const MAX_INPUT_BYTES = 64 * 1024;

/** Redis list of submission ids waiting to run. */
export const QUEUE_KEY = "submissions:queue";

/** A submission as the API returns it. */
export interface SubmissionView {
  id: string;
  language: string;
  status: Status;
  output: string | null;
  errorOutput: string | null;
  exitCode: number | null;
  timeMs: number | null;
}
