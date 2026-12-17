import { expect, mock, test } from "bun:test";
import { processSubmission, type StoredSubmission } from "./processor";
import type { RunResult } from "./sandbox";

const submission: StoredSubmission = {
  language: "py",
  code: "print(1)",
  input: "x",
  status: "Processing",
};
const success: RunResult = {
  status: "Success",
  output: "1\n",
  errorOutput: "",
  exitCode: 0,
  timeMs: 5,
};

function setup(stored: StoredSubmission | null, execute = mock(async () => success)) {
  const save = mock(async (_id: string, _result: RunResult) => {});
  return { save, execute, deps: { find: async () => stored, save, execute } };
}

test("runs the program and saves the result", async () => {
  const { deps, save, execute } = setup(submission);
  await processSubmission("id", deps);
  expect(execute).toHaveBeenCalledWith({ language: "py", code: "print(1)", input: "x" });
  expect(save).toHaveBeenCalledWith("id", success);
});

test("skips submissions that are finished or missing", async () => {
  for (const stored of [null, { ...submission, status: "Success" as const }]) {
    const { deps, save, execute } = setup(stored);
    await processSubmission("id", deps);
    expect(execute).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  }
});

test("a sandbox failure is saved as an internal error", async () => {
  const { deps, save } = setup(
    submission,
    mock(async () => {
      throw new Error("docker is down");
    }),
  );
  await processSubmission("id", deps);
  expect(save.mock.calls[0]?.[1].status).toBe("InternalError");
});

test("an unknown language never stays on Processing", async () => {
  const { deps, save, execute } = setup({ ...submission, language: "cobol" });
  await processSubmission("id", deps);
  expect(execute).not.toHaveBeenCalled();
  expect(save.mock.calls[0]?.[1].status).toBe("InternalError");
});

test("a database failure is thrown, so the caller can retry", async () => {
  const { deps } = setup(submission);
  deps.save.mockRejectedValue(new Error("database is down"));
  expect(processSubmission("id", deps)).rejects.toThrow("database is down");
});
