import { randomUUID } from "node:crypto";
import type { Language, Status } from "@compiler/shared";
import { type CommandResult, docker, dockerOrThrow } from "./docker";
import { languageConfigs } from "./languages";

export const RUNNER_IMAGE = "online-compiler-runner";
export const CONTAINER_LABEL = "online-compiler-job";

const RUN_TIMEOUT_MS = 5_000;
const COMPILE_TIMEOUT_MS = 10_000;
const RUN_MEMORY = "256m";
const COMPILE_MEMORY = "512m";
/** The container stops by itself after this long, in case the worker dies. */
const CONTAINER_LIFETIME_S = "60";

const CRASHES: Record<number, string> = {
  134: "Aborted",
  136: "Arithmetic error, such as division by zero",
  139: "Segmentation fault",
};

export interface Job {
  language: Language;
  code: string;
  input: string;
}

export interface RunResult {
  status: Exclude<Status, "Processing">;
  output: string;
  errorOutput: string;
  exitCode: number | null;
  timeMs: number | null;
}

function startContainer(name: string, memory: string) {
  return dockerOrThrow([
    "run",
    "--detach",
    "--rm",
    "--init",
    `--name=${name}`,
    `--label=${CONTAINER_LABEL}`,
    "--pull=never",
    "--network=none",
    "--ipc=none",
    "--user=1000:1000",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--read-only",
    "--tmpfs=/work:rw,exec,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=700",
    "--workdir=/work",
    "--env=HOME=/work",
    "--env=TMPDIR=/work",
    "--cpus=1",
    "--pids-limit=64",
    "--ulimit=core=0",
    `--memory=${memory}`,
    `--memory-swap=${memory}`,
    RUNNER_IMAGE,
    "sleep",
    CONTAINER_LIFETIME_S,
  ]);
}

/** Throws if the container is gone, since the result then says nothing about the user's program. */
async function ranOutOfMemory(name: string): Promise<boolean> {
  const events = await dockerOrThrow(["exec", name, "cat", "/sys/fs/cgroup/memory.events"]);
  return Number(/^oom_kill (\d+)/m.exec(events.stdout)?.[1] ?? 0) > 0;
}

async function runStatus(
  name: string,
  language: Language,
  run: CommandResult,
): Promise<RunResult["status"]> {
  if (!run.timedOut && run.exitCode === 0) return "Success";
  // Checked before the timeout: Node can run out of memory, then be cut off while crashing.
  if (language === "js" && run.stderr.includes("JavaScript heap out of memory")) {
    return "MemoryLimitExceeded";
  }
  if (run.timedOut) return "TimeLimitExceeded";
  return (await ranOutOfMemory(name)) ? "MemoryLimitExceeded" : "RuntimeError";
}

/** Runs one program in a fresh container. Throws when the sandbox fails, not when the program does. */
export async function execute({ language, code, input }: Job): Promise<RunResult> {
  const config = languageConfigs[language];
  const name = `${CONTAINER_LABEL}-${randomUUID()}`;
  const stopContainer = () => docker(["rm", "--force", name]);

  try {
    await startContainer(name, config.compile ? COMPILE_MEMORY : RUN_MEMORY);
    await dockerOrThrow(["exec", "-i", name, "sh", "-c", `cat > ${config.file}`], code);

    if (config.compile) {
      const compile = await docker(["exec", name, ...config.compile], {
        timeoutMs: COMPILE_TIMEOUT_MS,
        onTimeout: stopContainer,
      });
      if (compile.timedOut || compile.exitCode !== 0) {
        let errorOutput = compile.stderr;
        if (compile.timedOut) errorOutput += "\nCompiling took longer than 10 seconds.";
        else if (await ranOutOfMemory(name)) errorOutput += "\nCompiling needed too much memory.";
        const exitCode = compile.timedOut ? null : compile.exitCode;
        return { status: "CompileError", output: "", errorOutput, exitCode, timeMs: null };
      }
      await dockerOrThrow([
        "update",
        `--memory=${RUN_MEMORY}`,
        `--memory-swap=${RUN_MEMORY}`,
        name,
      ]);
    }

    const run = await docker(["exec", "-i", name, ...config.run], {
      stdin: input,
      timeoutMs: RUN_TIMEOUT_MS,
      onTimeout: stopContainer,
    });
    const status = await runStatus(name, language, run);
    const crash = status === "RuntimeError" ? CRASHES[run.exitCode] : undefined;
    return {
      status,
      output: run.stdout,
      errorOutput: crash ? `${run.stderr}${crash}\n` : run.stderr,
      exitCode: run.timedOut ? null : run.exitCode,
      timeMs: run.timeMs,
    };
  } finally {
    await stopContainer();
  }
}
