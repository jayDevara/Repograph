import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { readParseResult, validateParseResult, writeParseResult } from "../parser/data.mts";

const temporaryDirectory = await realpath(tmpdir());
const checkRoot = await mkdtemp(join(temporaryDirectory, "repograph-parser-check-"));
const repository = join(checkRoot, "repository");

async function put(path: string, contents: string): Promise<void> {
  const target = join(repository, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

try {
  await put("tsconfig.base.json", JSON.stringify({ compilerOptions: { paths: { "@core/*": ["./src/core/*"], "@assets/*": ["./src/*"] } } }));
  await put("tsconfig.json", JSON.stringify({ extends: "./tsconfig.base.json", compilerOptions: { module: "ESNext", moduleResolution: "Bundler" } }));
  await put("package.json", JSON.stringify({ dependencies: { "declared-but-not-installed": "1.0.0" } }));
  await put("src/main.ts", [
    'import { leaf } from "@core/leaf";',
    'import { leaf as again } from "./core/leaf.js";',
    'export { leaf } from "./core/leaf.js";',
    'export * from "./barrel";',
    'export * as namespace from "./barrel";',
    'const lazy = import("./lazy");',
    'const template = import(`./lazy`);',
    'const dynamicPath = "./lazy"; void import(dynamicPath);',
    'import "./style.css";',
    'import "@assets/style.css";',
    'import "node:fs";',
    'import "declared-but-not-installed";',
    'import "https://example.invalid/module.js";',
    'type T = import("./types").T;',
    'import "../../outside";',
    // An unresolved literal require must be counted, never silently ignored.
    'void require("./not-followed");',
    'void [leaf, again, lazy, template];',
  ].join("\n"));
  await writeFile(join(checkRoot, "outside.ts"), "export {};\n");
  await put("src/core/leaf.ts", "export const leaf = 1;\r\n");
  await put("src/barrel/index.ts", 'export * from "../core/leaf.js";\n');
  await put("src/lazy.ts", "export {};\n");
  await put("src/types.d.ts", "export type T = string;\n");
  await put("src/style.css", "body {}\n");
  await put("src/consumer.js", 'export { leaf } from "./core/leaf.js";\n');
  await put("src/broken.ts", "const =\n");
  await put("src/skipped-user.ts", 'import "./broken"; import "../dist/omitted";\n');
  await put("dist/omitted.ts", "export {};\n");
  await put(".hidden/omitted.ts", "export {};\n");
  await put("node_modules/uninstalled/index.ts", "export {};\n");
  await put("src/empty.mts", "");
  await put("src/common.cts", "export {};\n");
  await put("src/module.mjs", 'export * from "./consumer.js";\n');
  await put("src/common.cjs", "module.exports = {};\n");
  await put("src/view.tsx", "export const view = <div />;\n");
  await put("src/view.jsx", "export const view = <div />;\n");
  // A few hundred files across whole folders verifies structural selection and
  // immediate-parent grouping, including completely unreferenced leaves.
  for (let folder = 0; folder < 24; folder++) {
    for (let leaf = 0; leaf < 8; leaf++) {
      await put(`src/groups/g${folder}/leaf${leaf}.ts`, `export const value = ${leaf};\n`);
    }
  }

  const result = validateParseResult(await parseRepository(repository));
  assert.equal(result.coverage.files.found, result.coverage.files.parsed + result.coverage.files.skipped);
  assert.equal(result.files.length, 205);
  assert.equal(result.coverage.modules, 27);
  assert(result.files.every((file) => file.module === posix.dirname(file.path)));
  assert.equal(result.coverage.byKind["re-export"].total, 6);
  assert.equal(result.coverage.byKind["re-export"].resolved, 6);
  assert.equal(result.coverage.imports.unresolved, 2);
  assert(result.imports.some((entry) => entry.specifier === "./not-followed" && entry.status === "unresolved" && entry.reason === "module-not-found"));
  assert(result.imports.some((entry) => entry.status === "unresolved" && entry.reason === "non-literal-dynamic-import"));
  assert(result.imports.some((entry) => entry.status === "excluded" && entry.reason === "syntax-error"));
  assert(result.imports.some((entry) => entry.status === "excluded" && entry.reason === "excluded-directory"));
  assert(result.imports.some((entry) => entry.specifier === "@assets/style.css" && entry.status === "excluded" && entry.reason === "unsupported-extension"));
  assert(result.imports.some((entry) => entry.status === "external" && entry.reason === "outside-repository"));
  assert.equal(result.imports.filter((entry) => entry.status === "external").length, 4);
  assert.equal(result.configurationDiagnostics.length, 0);
  const main = result.files.find((file) => file.path === "src/main.ts");
  assert.equal(main?.fanOut, 4);
  assert.equal(result.edges.filter((edge) => edge.source === "src/main.ts" && edge.target === "src/core/leaf.ts" && edge.kind === "import").length, 1);
  assert.equal(result.files.find((file) => file.path === "src/empty.mts")?.lineCount, 0);
  const leaf = result.files.find((file) => file.path === "src/core/leaf.ts");
  assert.equal(leaf?.lineCount, 1);
  assert.equal(leaf?.fanIn, 3);
  assert.equal(leaf?.contentHash, createHash("sha256").update("export const leaf = 1;\r\n").digest("hex"));
  const dataPath = join(checkRoot, "result.json");
  await writeParseResult(dataPath, result);
  assert.deepEqual(await readParseResult(dataPath), result);
  assert.throws(() => validateParseResult({ ...result, schemaVersion: 2 }), /Invalid parser data/);
  assert.throws(() => validateParseResult({ ...result, edges: [] }), /edges must match/);
  assert.throws(() => validateParseResult({ ...result, coverage: { ...result.coverage, modules: 999 } }), /coverage/);
  const raw: unknown = JSON.parse(await readFile(dataPath, "utf8"));
  assert.deepEqual(validateParseResult(raw), result);
  console.log(`Structural fixture: ${result.files.length} parsed files, ${result.coverage.modules} folders; all re-exports resolve; deduplication, fan counts, exclusions and typed round-trip pass.`);

  const renameRoot = join(checkRoot, "rename");
  await mkdir(renameRoot);
  await writeFile(join(renameRoot, "main.ts"), 'import { value } from "./target";\nvoid value;\n');
  await writeFile(join(renameRoot, "target.ts"), "export const value = 1;\n");
  assert.equal((await parseRepository(renameRoot)).coverage.imports.unresolved, 0);
  await rename(join(renameRoot, "target.ts"), join(renameRoot, "renamed.ts"));
  const renamed = validateParseResult(await parseRepository(renameRoot));
  assert.equal(renamed.coverage.imports.unresolved, 1);
  assert.equal(renamed.edges.length, 0);
  const failure = renamed.imports[0];
  assert(failure?.status === "unresolved");
  assert.equal(failure.reason, "module-not-found");
  assert.equal(failure.specifier, "./target");
  console.log(`Rename check: exactly 1 unresolved import, ${failure.source}:${failure.line}, ${failure.reason}: ${failure.detail}`);

  const invalidConfig = join(checkRoot, "invalid-config");
  await mkdir(invalidConfig);
  await writeFile(join(invalidConfig, "tsconfig.json"), '{ "extends": "./missing-config.json" }');
  await writeFile(join(invalidConfig, "main.ts"), 'import "./missing";\n');
  const invalid = validateParseResult(await parseRepository(invalidConfig));
  assert(invalid.configurationDiagnostics.length > 0);
  assert(invalid.imports.some((entry) => entry.status === "unresolved" && entry.reason === "configuration-error"));
  await writeFile(join(invalidConfig, "tsconfig.json"), "{}");
  await writeFile(join(invalidConfig, "package.json"), JSON.stringify({ devDependencies: { "local-package": "workspace:*" } }));
  await writeFile(join(invalidConfig, "main.ts"), 'export * from "local-package";\n');
  const local = validateParseResult(await parseRepository(invalidConfig));
  assert.equal(local.coverage.byKind["re-export"].unresolved, 1);
  assert(local.imports.some((entry) => entry.status === "unresolved" && entry.detail.includes("workspace:*")));
  console.log("Invalid configuration stays visible; invalid serialized contracts fail loudly.");

  const modesRoot = join(checkRoot, "conditions");
  const dualPackage = join(modesRoot, "node_modules", "dual");
  await mkdir(dualPackage, { recursive: true });
  await writeFile(join(modesRoot, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" } }));
  await writeFile(join(dualPackage, "package.json"), JSON.stringify({ name: "dual", exports: { ".": { import: "./import.d.mts", require: "./require.d.cts" } } }));
  await writeFile(join(dualPackage, "import.d.mts"), "export type Marker = 'import';\n");
  await writeFile(join(dualPackage, "require.d.cts"), "export type Marker = 'require';\n");
  await writeFile(join(modesRoot, "main.cts"), [
    'import type { Marker } from "dual";',
    'void import("dual");',
    'import type { Marker as Forced } from "dual" with { "resolution-mode": "import" };',
  ].join("\n"));
  await writeFile(join(modesRoot, "main.mts"), 'import type { Marker } from "dual";\n');
  const modes = validateParseResult(await parseRepository(modesRoot));
  assert.equal(modes.coverage.imports.unresolved, 0);
  for (const entry of modes.imports) {
    assert(entry.status === "external" && entry.target !== null);
    const requireMode = entry.source === "main.cts" && entry.line === 1;
    assert.equal(entry.resolutionMode, requireMode ? "require" : "import");
    assert(entry.target.endsWith(requireMode ? "require.d.cts" : "import.d.mts"));
  }
  console.log("Conditional exports follow compiler import/require modes, including dynamic imports and type-only overrides.");
} finally {
  const cleanupTarget = resolve(checkRoot);
  if (dirname(cleanupTarget) !== temporaryDirectory || !cleanupTarget.startsWith(join(temporaryDirectory, "repograph-parser-check-"))) {
    throw new Error(`Refusing cleanup outside the temporary check directory: ${cleanupTarget}`);
  }
  await rm(cleanupTarget, { recursive: true, force: true });
}
