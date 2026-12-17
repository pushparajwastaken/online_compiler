/** Longest output kept per stream. */
const MAX_STREAM_BYTES = 64 * 1024;

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  timeMs: number;
}

interface CommandOptions {
  stdin?: string;
  timeoutMs?: number;
  /** Must end the work the command is waiting for; stopping the CLI alone does not. */
  onTimeout?: () => Promise<unknown>;
}

/** Keeps the first 64 KB but reads to the end, so the program is never blocked on a full pipe. */
async function readCapped(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  let kept = 0;
  let cut = false;
  for await (const chunk of stream) {
    const part = chunk.subarray(0, MAX_STREAM_BYTES - kept);
    if (part.length < chunk.length) cut = true;
    kept += part.length;
    text += decoder.decode(part, { stream: true });
  }
  // When cut, a half-received character is dropped rather than flushed as a replacement mark.
  text = cut ? `${text}\n[output cut at 64 KB]` : text + decoder.decode();
  return text.replaceAll("\0", "");
}

/** Runs the Docker CLI. Throws only if the CLI itself is missing. */
export async function docker(args: string[], options: CommandOptions = {}): Promise<CommandResult> {
  const started = performance.now();
  const child = Bun.spawn(["docker", ...args], {
    stdin: new Blob([options.stdin ?? ""]),
    stdout: "pipe",
    stderr: "pipe",
  });

  let timedOut = false;
  const timer = setTimeout(async () => {
    timedOut = true;
    try {
      await options.onTimeout?.();
    } finally {
      child.kill();
    }
  }, options.timeoutMs ?? 20_000);

  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      readCapped(child.stdout),
      readCapped(child.stderr),
      child.exited,
    ]);
    const timeMs = Math.round(performance.now() - started);
    return { exitCode, stdout, stderr, timedOut, timeMs };
  } finally {
    clearTimeout(timer);
  }
}

/** For steps that are ours rather than the user's: any failure is an error. */
export async function dockerOrThrow(args: string[], stdin?: string): Promise<CommandResult> {
  const result = await docker(args, { stdin });
  if (result.timedOut || result.exitCode !== 0) {
    throw new Error(`docker ${args[0]} failed: ${result.stderr.trim() || "timed out"}`);
  }
  return result;
}
