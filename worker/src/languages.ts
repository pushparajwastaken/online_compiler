import type { Language } from "@compiler/shared";

interface LanguageConfig {
  file: string;
  compile?: string[];
  run: string[];
}

/** To add a language: install it in Dockerfile.runner, add its id to @compiler/shared, add it here. */
export const languageConfigs: Record<Language, LanguageConfig> = {
  cpp: {
    file: "main.cpp",
    compile: ["g++", "-std=c++20", "-O2", "-o", "main", "main.cpp"],
    run: ["./main"],
  },
  js: {
    file: "main.js",
    // Node would otherwise stop at about half of the container's memory.
    run: ["node", "--max-old-space-size=200", "main.js"],
  },
  py: {
    file: "main.py",
    // Unbuffered, so output printed before a time limit is not lost.
    run: ["python3", "-u", "main.py"],
  },
};
