import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Exercise the renderer at the terminal without a browser or added test runner.
const source = await readFile(new URL("../components/map/explanation-prose.tsx", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText
  .replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve("react/jsx-runtime")))
  .replaceAll('"react"', JSON.stringify(import.meta.resolve("react")));
const renderer: { ExplanationProse: ComponentType<{ text: string; paths: readonly string[]; reveal: (path: string) => void }> } =
  await import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
const html = renderToStaticMarkup(createElement(renderer.ExplanationProse, {
  text: "# Unexpected heading\n\n**Uses** `logic/value.ts`.\n\n- logic/task.ts imports logic/value.ts.\n- unknown/logic/value.ts stays text.\n\n[logic/task.ts](javascript:alert) <script>alert(1)</script>\n\n`logic/value.ts` and `.` and **`logic/task.ts`**.",
  paths: ["logic/value.ts", "logic/task.ts", "logic", "."], reveal: () => {},
}));
assert(html.includes("<strong>Uses</strong>"));
assert(html.includes("<code><button"));
assert(html.includes("<ul><li>"));
assert(!/[`*#]/.test(html));
assert(!/<h[1-6]\b|<script>|href=/.test(html));
assert(html.includes("&lt;script&gt;"), "HTML must remain inert text.");
assert(html.includes("unknown/logic/value.ts stays text."), "Unknown paths must not acquire suffix links.");
assert.equal((html.match(/aria-label="logic\/value.ts, select on map"/g) ?? []).length, 3, "Path links must survive sentence punctuation and inline code.");
assert(html.includes('aria-label="Repository root, select on map"'));
console.log("Explanation rendering checks passed: code, bold, bullets, complete path links, punctuation, root selection and inert HTML.");
