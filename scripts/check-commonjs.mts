import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { readParseResult, validateParseResult, writeParseResult } from "../parser/data.mts";
import { summarizeMapCoverage } from "../lib/map-coverage.mts";

const temporaryDirectory = await realpath(tmpdir());
const root = await mkdtemp(join(temporaryDirectory, "repograph-commonjs-check-"));
async function put(path: string, contents: string): Promise<void> {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

try {
  await put("package.json", JSON.stringify({ dependencies: { express: "5" } }));
  await put("jsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@model/*": ["./model/*"] } } }));
  await put("app.js", [
    "const express = require('express');",
    "const router = require('./routes');",
    "const again = require('./routes/index.js');",
    "import routes from './routes/index.js';",
    "const { user } = require('@model/user');",
    "require('./absent'); require('./style.css'); require('./dist/omitted'); require('node:fs');",
    "require(`./model/user`); require(target); require('./' + name);",
    "const app = express(); app.use('/users', router); module.exports = app;",
  ].join("\n"));
  await put("routes/index.js", "const router = require('express').Router(); router.get('/:id', require('../controller/user')); module.exports = router;");
  await put("controller/user.js", "const model = require('../model/user'); exports.show = (req, res) => res.json(model.user);");
  await put("model/user.js", "exports.user = {}; exports['find'] = () => {}; module.exports.save = () => {}; module['exports']['remove'] = () => {}; exports[dynamic] = 1;");
  await put("middleware/auth.cjs", "module.exports = { authorize() {}, token, 'quoted-name': 1, ['literal']: 2, [dynamic]: 3, ...unknown };");
  await put("service/loader.cts", "module.exports = function load() {}; module.exports.load = () => {};");
  await put("style.css", "body {}");
  await put("dist/omitted.js", "module.exports = {};");
  await put("shadow.js", [
    "function a(require, exports, module) { require('./fake'); exports.fake = 1; module.exports = { fake: 1 }; }",
    "function b() { require('./fake'); var require = loader; }",
    "{ const require = loader; require('./fake'); }",
    "const holder = { require() {} }; holder.require('./fake');",
    "const text = \"require('./fake')\"; // require('./fake')",
  ].join("\n"));
  await put("ambient.ts", "declare function require(name: string): unknown; require('./model/user');");

  const result = validateParseResult(await parseRepository(root));
  assert.equal(result.adapter, "express");
  assert.deepEqual(result.routes, []);
  assert.equal(result.edges.filter((edge) => edge.source === "app.js" && edge.target === "routes/index.js").length, 1);
  assert.equal(result.imports.filter((entry) => entry.source === "app.js" && entry.status === "resolved" && entry.target === "routes/index.js").length, 3);
  assert(result.imports.some((entry) => entry.specifier === "@model/user" && entry.status === "resolved"));
  assert(result.imports.some((entry) => entry.source === "ambient.ts" && entry.status === "resolved"));
  assert.equal(result.imports.filter((entry) => entry.source === "shadow.js").length, 0);
  assert(result.imports.some((entry) => entry.specifier === "./style.css" && entry.status === "excluded"));
  assert(result.imports.some((entry) => entry.specifier === "./dist/omitted" && entry.status === "excluded"));
  assert(result.imports.some((entry) => entry.specifier === "node:fs" && entry.status === "external"));
  assert.equal(result.imports.filter((entry) => entry.status === "unresolved" && entry.reason === "non-literal-require").length, 2);
  assert(result.imports.filter((entry) => entry.source !== "app.js" || entry.line !== 4).every((entry) => entry.resolutionMode === "require"));
  const names = (path: string) => result.files.find((file) => file.path === path)?.commonJsExports;
  assert.deepEqual(names("app.js"), ["default"]);
  assert.deepEqual(names("controller/user.js"), ["show"]);
  assert.deepEqual(names("model/user.js"), ["find", "remove", "save", "user"]);
  assert.deepEqual(names("middleware/auth.cjs"), ["authorize", "default", "literal", "quoted-name", "token"]);
  assert.deepEqual(names("service/loader.cts"), ["default", "load"]);
  assert.deepEqual(names("shadow.js"), []);
  assert.equal(summarizeMapCoverage(result).nonExternalImports, result.imports.filter((entry) => entry.status !== "external").length);
  assert(summarizeMapCoverage(result).nonExternalImports > 0);
  assert.throws(() => validateParseResult({ ...result, files: result.files.map((file) => ({ ...file, commonJsExports: [1] })) }), /Invalid parser data/);
  const output = join(temporaryDirectory, `${root.split(/[\\/]/).pop()}.json`);
  try {
    await writeParseResult(output, result);
    assert.deepEqual(await readParseResult(output), result);
    const legacy = { ...result, files: result.files.map(({ commonJsExports, ...file }) => {
      assert(commonJsExports);
      return file;
    }) };
    assert.equal(validateParseResult(legacy).files[0].commonJsExports, undefined);
  } finally {
    await rm(output, { force: true });
  }

  // A package self-reference keeps both conditional-export targets inside the graph.
  await put("conditional/package.json", JSON.stringify({ name: "dual", type: "module", exports: { ".": { import: "./import.mjs", require: "./require.cjs" } } }));
  await put("conditional/tsconfig.json", JSON.stringify({ compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" } }));
  await put("conditional/import.mjs", "export default 1;");
  await put("conditional/require.cjs", "module.exports = 2;");
  await put("conditional/main.mjs", "import value from 'dual'; const other = require('dual');");
  const conditional = validateParseResult(await parseRepository(root));
  assert.deepEqual(conditional.edges.filter((edge) => edge.source === "conditional/main.mjs").map((edge) => edge.target).sort(), ["conditional/import.mjs", "conditional/require.cjs"]);
  console.log(`CommonJS checks passed: ${result.edges.length} edges from ${result.coverage.imports.total} import occurrences; exports, mixed syntax, shadowing, coverage, aliases, exclusions, conditions and JSON round-trip.`);
} finally {
  if (dirname(root) !== temporaryDirectory) throw new Error("Refusing cleanup outside temporary directory.");
  await rm(root, { recursive: true, force: true });
}
