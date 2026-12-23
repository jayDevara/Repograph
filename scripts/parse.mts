import { resolve } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { readParseResult, writeParseResult } from "../parser/data.mts";
import type { ParseResult } from "../parser/types.mts";

function printSummary(result: ParseResult): void {
  const { coverage } = result;
  console.log(`Repository: ${result.root}`);
  console.log(`Adapter: ${result.adapter}`);
  console.log(`Exactly recovered routes: ${result.routes.length}`);
  console.log(`Files found: ${coverage.files.found}; parsed: ${coverage.files.parsed}; skipped: ${coverage.files.skipped}`);
  console.log(`Modules (folders): ${coverage.modules}; deduplicated edges: ${result.edges.length}`);
  for (const [reason, count] of Object.entries(coverage.files.byReason)) {
    if (count) console.log(`Skipped ${reason}: ${count}`);
  }
  for (const [kind, count] of [["all imports", coverage.imports], ...Object.entries(coverage.byKind)] as const) {
    console.log(`${kind}: ${count.total} seen; ${count.resolved} resolved; ${count.external} external; ${count.excluded} excluded; ${count.unresolved} unresolved`);
  }
  for (const diagnostic of result.configurationDiagnostics) console.log(`Configuration ${diagnostic.path}: ${diagnostic.detail}`);
  const failures = result.imports.filter((entry) => entry.status === "unresolved");
  for (const entry of failures.slice(0, 10)) {
    console.log(`${entry.source}:${entry.line}:${entry.column} ${entry.kind} ${JSON.stringify(entry.specifier)}: ${entry.reason}: ${entry.detail}`);
  }
  if (failures.length > 10) console.log(`${failures.length - 10} more unresolved imports; --output retains every outcome and every skipped path.`);
  const sourceSkips = result.skippedFiles.filter((entry) => entry.reason === "syntax-error" || entry.reason === "read-error");
  for (const entry of sourceSkips.slice(0, 10)) console.log(`Skipped ${entry.path}: ${entry.reason}: ${entry.detail}`);
  if (sourceSkips.length > 10) console.log(`${sourceSkips.length - 10} more source skips; --output retains every reason.`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log("Usage: pnpm parse <directory> [--output <result.json>]\n       pnpm parse --read <result.json>");
    return;
  }
  if (args.length === 2 && args[0] === "--read") {
    const result = await readParseResult(resolve(args[1]));
    printSummary(result);
    console.log("Validated ParseResult schemaVersion 1, coverage, edge endpoints and fan counts.");
    return;
  }
  if (!args[0] || args[0].startsWith("-") || !(args.length === 1 || (args.length === 3 && args[1] === "--output" && args[2]))) {
    throw new Error("Usage: pnpm parse <directory> [--output <result.json>] or pnpm parse --read <result.json>");
  }
  const result = await parseRepository(resolve(args[0]));
  printSummary(result);
  if (args[2]) {
    const path = resolve(args[2]);
    await writeParseResult(path, result);
    console.log(`Wrote ParseResult schemaVersion 1: ${path}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
