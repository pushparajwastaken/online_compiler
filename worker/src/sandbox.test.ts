import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Language } from "@compiler/shared";
import { docker } from "./docker";
import { CONTAINER_LABEL, execute } from "./sandbox";

// These run real containers: Docker must be up and `bun run runner:build` done.
setDefaultTimeout(40_000);

const run = (language: Language, code: string, input = "") => execute({ language, code, input });

describe("running programs", () => {
  const echo: Record<Language, string> = {
    cpp: `#include <iostream>
#include <string>
int main() { std::string s; std::getline(std::cin, s); std::cout << "hi " << s << "\\n"; }`,
    js: `console.log("hi " + require("fs").readFileSync(0, "utf8").trim());`,
    py: `print("hi " + input())`,
  };

  for (const language of ["cpp", "js", "py"] as const) {
    test(`${language} reads input and prints output`, async () => {
      const result = await run(language, echo[language], "Zoë ✓\n");
      expect(result).toMatchObject({ status: "Success", output: "hi Zoë ✓\n", exitCode: 0 });
      expect(result.timeMs).toBeGreaterThan(0);
    });
  }

  test("a C++ program using the whole standard library compiles", async () => {
    const result = await run("cpp", `#include <bits/stdc++.h>\nint main() { std::cout << 1; }`);
    expect(result).toMatchObject({ status: "Success", output: "1" });
  });

  test("a program may ignore its input", async () => {
    const result = await run("py", "print(1)", "x".repeat(60_000));
    expect(result).toMatchObject({ status: "Success", output: "1\n" });
  });

  test("NUL bytes are removed, because Postgres cannot store them", async () => {
    const result = await run("py", `print("a\\0b")`);
    expect(result.output).toBe("ab\n");
  });
});

describe("failures", () => {
  test("compile error includes the compiler's message", async () => {
    const result = await run("cpp", "int main() { return x; }");
    expect(result.status).toBe("CompileError");
    expect(result.errorOutput).toContain("main.cpp:1");
    expect(result.timeMs).toBeNull();
  });

  test("runtime error keeps output, error output and exit code", async () => {
    const result = await run("py", `print("before")\nraise SystemExit(3)`);
    expect(result).toMatchObject({ status: "RuntimeError", output: "before\n", exitCode: 3 });
  });

  test("a crash is explained", async () => {
    const result = await run("cpp", "int main() { volatile int* p = nullptr; *p = 1; }");
    expect(result).toMatchObject({ status: "RuntimeError", exitCode: 139 });
    expect(result.errorOutput).toContain("Segmentation fault");
  });
});

describe("limits", () => {
  test("infinite loop hits the time limit and keeps earlier output", async () => {
    const result = await run("py", `print("start")\nwhile True: pass`);
    expect(result).toMatchObject({ status: "TimeLimitExceeded", output: "start\n", exitCode: null });
  });

  test("memory hogs hit the memory limit", async () => {
    const py = await run("py", "x = bytearray(1024 * 1024 * 400)\nprint(len(x))");
    expect(py.status).toBe("MemoryLimitExceeded");
    const js = await run("js", "const a = []; while (true) a.push(new Array(1e5).fill({}));");
    expect(js.status).toBe("MemoryLimitExceeded");
    const cpp = await run(
      "cpp",
      `#include <vector>
#include <cstdio>
int main() { std::vector<char> v(400u * 1024 * 1024, 1); std::printf("%d", v[12345]); }`,
    );
    expect(cpp.status).toBe("MemoryLimitExceeded");
  });

  test("fork bomb is contained and the next program still runs", async () => {
    const bomb = await run("py", "import os\nwhile True:\n  try: os.fork()\n  except OSError: pass");
    expect(bomb.status).not.toBe("Success");
    expect((await run("py", "print(1)")).status).toBe("Success");
  });

  test("large output is cut with a note", async () => {
    const result = await run("py", `print("é" * 1_000_000)`);
    expect(result.status).toBe("Success");
    expect(result.output).toEndWith("[output cut at 64 KB]");
    expect(result.output.length).toBeLessThan(70_000);
    expect(result.output).not.toContain("�");
  });
});

describe("isolation", () => {
  test("no network", async () => {
    const result = await run(
      "py",
      `import socket\nsocket.setdefaulttimeout(2)\nsocket.create_connection(("1.1.1.1", 53))`,
    );
    expect(result.status).toBe("RuntimeError");
    expect(result.errorOutput).toContain("unreachable");
  });

  test("runs as a normal user on a read-only filesystem, without the worker's secrets", async () => {
    const result = await run(
      "py",
      `import os
print(os.getuid(), "DATABASE_URL" in os.environ)
open("/work/ok", "w").write("x")
for path in ("/etc/x", "/usr/x", "/tmp/x", "/home/node/x"):
    try:
        open(path, "w")
        print("wrote", path)
    except OSError:
        pass`,
    );
    expect(result).toMatchObject({ status: "Success", output: "1000 False\n" });
  });
});

afterAll(async () => {
  const left = await docker(["ps", "-aq", "--filter", `label=${CONTAINER_LABEL}`]);
  expect(left.stdout).toBe("");
});
