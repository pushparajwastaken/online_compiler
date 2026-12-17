import type { Language } from "@compiler/shared";

export const languageNames: Record<Language, string> = {
  cpp: "C++",
  js: "JavaScript",
  py: "Python",
};

export const templates: Record<Language, string> = {
  cpp: `#include <iostream>

int main() {
    std::cout << "Hello, world!" << std::endl;
    return 0;
}
`,
  js: `console.log("Hello, world!");
`,
  py: `print("Hello, world!")
`,
};
