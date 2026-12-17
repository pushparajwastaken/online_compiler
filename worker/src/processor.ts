import { isLanguage, type Status } from "@compiler/shared";
import type { Job, RunResult } from "./sandbox";

export interface StoredSubmission {
  language: string;
  code: string;
  input: string;
  status: Status;
}

interface Deps {
  find(id: string): Promise<StoredSubmission | null>;
  save(id: string, result: RunResult): Promise<void>;
  execute(job: Job): Promise<RunResult>;
}

function internalError(message: string): RunResult {
  return {
    status: "InternalError",
    output: "",
    errorOutput: message,
    exitCode: null,
    timeMs: null,
  };
}

async function runSafely(submission: StoredSubmission, execute: Deps["execute"]) {
  const { language, code, input } = submission;
  if (!isLanguage(language)) return internalError(`"${language}" is not supported.`);
  try {
    return await execute({ language, code, input });
  } catch (error) {
    console.error("Sandbox failure:", error);
    return internalError("The program could not be run. This is a server problem, not your code.");
  }
}

/** Safe to repeat: a finished submission is left alone. Throws only when the database fails. */
export async function processSubmission(id: string, deps: Deps): Promise<void> {
  const submission = await deps.find(id);
  if (submission?.status !== "Processing") return;
  await deps.save(id, await runSafely(submission, deps.execute));
}
