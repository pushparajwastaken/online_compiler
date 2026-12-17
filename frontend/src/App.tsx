import { cpp } from "@codemirror/lang-cpp";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { LANGUAGES, type Language, type Status, type SubmissionView } from "@compiler/shared";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { useEffect, useRef, useState } from "react";
import { runProgram } from "./api";
import { Button } from "./components/ui/button";
import { languageNames, templates } from "./templates";

const editorLabel = EditorView.contentAttributes.of({ "aria-label": "Code" });
const extensions = {
  cpp: [cpp(), editorLabel],
  js: [javascript(), editorLabel],
  py: [python(), editorLabel],
};

const statusText: Record<Status, string> = {
  Processing: "Running…",
  Success: "Success",
  CompileError: "Compile error",
  RuntimeError: "Runtime error",
  TimeLimitExceeded: "Time limit exceeded (5 s)",
  MemoryLimitExceeded: "Memory limit exceeded (256 MB)",
  InternalError: "Internal error",
};

type View =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "failed"; message: string }
  | { kind: "done"; result: SubmissionView };

function Result({ result }: { result: SubmissionView }) {
  return (
    <>
      {result.output && (
        <pre className="whitespace-pre-wrap break-words font-mono text-sm">{result.output}</pre>
      )}
      {result.errorOutput && (
        <pre className="whitespace-pre-wrap break-words font-mono text-red-700 text-sm">
          {result.errorOutput}
        </pre>
      )}
      {!result.output && !result.errorOutput && (
        <p className="text-muted-foreground text-sm">The program printed nothing.</p>
      )}
    </>
  );
}

function StatusLine({ view }: { view: View }) {
  if (view.kind === "idle") return null;
  if (view.kind === "running") return <span>{statusText.Processing}</span>;
  if (view.kind === "failed") return <span className="text-red-700">Could not run</span>;

  const { status, exitCode, timeMs } = view.result;
  const details = [
    exitCode !== null && `exit code ${exitCode}`,
    timeMs !== null && `${(timeMs / 1000).toFixed(2)} s`,
  ].filter(Boolean);
  return (
    <>
      <span className={status === "Success" ? "text-green-700" : "text-red-700"}>
        {statusText[status]}
      </span>
      {details.length > 0 && (
        <span className="font-normal text-muted-foreground"> · {details.join(" · ")}</span>
      )}
    </>
  );
}

export function App() {
  const [language, setLanguage] = useState<Language>("cpp");
  const [drafts, setDrafts] = useState(templates);
  const [input, setInput] = useState("");
  const [view, setView] = useState<View>({ kind: "idle" });
  const running = view.kind === "running";

  async function run() {
    if (running) return;
    setView({ kind: "running" });
    try {
      const request = { language, code: drafts[language], input };
      const result = await runProgram(request, AbortSignal.timeout(90_000));
      setView({ kind: "done", result });
    } catch (error) {
      setView({ kind: "failed", message: (error as Error).message });
    }
  }

  const latestRun = useRef(run);
  useEffect(() => {
    latestRun.current = run;
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
      // The editor would otherwise also insert a blank line.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) void latestRun.current();
    }
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  return (
    <div className="flex min-h-screen flex-col md:h-screen">
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <h1 className="mr-2 font-semibold">Online compiler</h1>
        <fieldset className="flex gap-1" disabled={running}>
          <legend className="sr-only">Language</legend>
          {LANGUAGES.map((id) => (
            <Button
              key={id}
              size="sm"
              variant={id === language ? "secondary" : "ghost"}
              aria-pressed={id === language}
              onClick={() => {
                setLanguage(id);
                setView({ kind: "idle" });
              }}
            >
              {languageNames[id]}
            </Button>
          ))}
        </fieldset>
        <Button size="sm" className="ml-auto" disabled={running} onClick={run}>
          {running ? "Running…" : "Run"}
        </Button>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2">
        <section aria-label="Editor" className="h-[50vh] min-h-0 border-b md:h-auto md:border-r">
          <CodeMirror
            key={language}
            className="h-full text-sm"
            height="100%"
            value={drafts[language]}
            extensions={extensions[language]}
            onChange={(code) => setDrafts((all) => ({ ...all, [language]: code }))}
          />
        </section>

        <div className="flex min-h-0 min-w-0 flex-col">
          <label className="flex flex-col gap-2 border-b p-4 font-medium text-sm">
            Program input
            <textarea
              className="h-24 resize-y rounded-md border p-2 font-mono font-normal placeholder:text-muted-foreground"
              placeholder="Text your program reads from standard input"
              spellCheck={false}
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
          </label>
          <section aria-label="Output" className="flex min-h-40 flex-1 flex-col gap-3 overflow-auto p-4">
            <h2 className="font-medium text-sm" aria-live="polite">
              Output {view.kind !== "idle" && "· "}
              <StatusLine view={view} />
            </h2>
            {view.kind === "idle" && (
              <p className="text-muted-foreground text-sm">Press Run or Ctrl+Enter.</p>
            )}
            {view.kind === "failed" && <p className="text-sm">{view.message}</p>}
            {view.kind === "done" && <Result result={view.result} />}
          </section>
        </div>
      </main>
    </div>
  );
}
