import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { calculateCoverage } from "../parser/coverage.mts";
import type { ImportOutcome } from "../parser/types.mts";
import { summarizeMapCoverage } from "../lib/map-coverage.mts";

const root = await mkdtemp(join(tmpdir(), "repograph-coverage-"));
try {
  await writeFile(join(root, "source.ts"), [
    "import { value } from './target';",
    "import { value as again } from './target';",
    "import 'node:fs';",
    "import './style.css';",
    "import './missing';",
    "const path = './target'; void import(path);",
  ].join("\n"));
  await writeFile(join(root, "target.ts"), "export const value = 1;\n");
  await writeFile(join(root, "style.css"), "body {}\n");
  const result = await parseRepository(root);
  const summary = summarizeMapCoverage(result);
  assert.equal(result.edges.length, 1, "Repeated imports share one graph edge.");
  assert.deepEqual(result.coverage.imports, { total: 6, resolved: 2, external: 1, excluded: 1, unresolved: 2 });
  assert.equal(summary.nonExternalImports, 5);
  assert.equal(summary.percentage, 40, "Count import occurrences, including excluded targets but excluding externals.");
  assert.equal(summary.partial, true);
  assert.deepEqual(summary.unresolvedReasons, [["module-not-found", 1], ["non-literal-dynamic-import", 1]]);

  const resolved = result.imports.find((entry) => entry.status === "resolved");
  const unresolved = result.imports.find((entry) => entry.status === "unresolved");
  assert.ok(resolved && unresolved);
  const almostCompleteImports: ImportOutcome[] = [...Array.from({ length: 10_000 }, () => resolved), unresolved];
  const almostComplete = summarizeMapCoverage({
    imports: almostCompleteImports, configurationDiagnostics: [],
    coverage: calculateCoverage(result.files, [], almostCompleteImports),
  });
  assert.equal(almostComplete.percentage, 99.9, "A remaining unresolved import must never round up to 100%.");
  assert.equal(almostComplete.partial, true);

  await rm(join(root, "style.css"));
  await writeFile(join(root, "source.ts"), "import { value } from './target';\n");
  const complete = await parseRepository(root);
  assert.equal(summarizeMapCoverage(complete).percentage, 100);
  assert.equal(summarizeMapCoverage(complete).partial, false);
  await writeFile(join(root, "README.md"), "Not source code.\n");
  const withSkippedFile = summarizeMapCoverage(await parseRepository(root));
  assert.equal(withSkippedFile.percentage, 100);
  assert.equal(withSkippedFile.partial, true, "100% of known imports does not hide skipped files.");
  await rm(join(root, "README.md"));

  await writeFile(join(root, "source.ts"), "import 'node:fs';\n");
  const externalOnly = await parseRepository(root);
  assert.equal(summarizeMapCoverage(externalOnly).percentage, null, "No non-external imports means N/A, not 100%.");
  assert.equal(summarizeMapCoverage(externalOnly).partial, false);
  assert.equal(summarizeMapCoverage({ ...externalOnly,
    configurationDiagnostics: [{ path: "tsconfig.json", detail: "Cannot load inherited configuration." }],
  }).partial, true);

  await writeFile(join(root, "source.ts"), "import './missing';\n");
  assert.equal(summarizeMapCoverage(await parseRepository(root)).percentage, 0);
  await rm(join(root, "source.ts"));
  await rm(join(root, "target.ts"));
  const empty = await parseRepository(root);
  assert.equal(empty.coverage.files.parsed, 0);
  assert.equal(summarizeMapCoverage(empty).percentage, null);
  console.log("Coverage checks passed: real parser outcomes, deduplicated edges, skipped/external imports, reason counts, rounding, configuration diagnostics and empty analyses.");
} finally { await rm(root, { recursive: true, force: true }); }
