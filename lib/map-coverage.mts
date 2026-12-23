import type { ParseResult } from "../parser/types.mts";

export function summarizeMapCoverage(result: Pick<ParseResult, "coverage" | "imports" | "configurationDiagnostics">) {
  const { files, imports } = result.coverage;
  const nonExternalImports = imports.resolved + imports.unresolved + imports.excluded;
  // Never round an incomplete result up to 100%. Unknown imports in skipped files
  // cannot be measured, so this figure describes import resolution, not all code.
  const percentage = nonExternalImports === 0 ? null : Math.floor(imports.resolved * 1000 / nonExternalImports) / 10;
  const unresolved = new Map<string, number>();
  for (const entry of result.imports) {
    if (entry.status === "unresolved") unresolved.set(entry.reason, (unresolved.get(entry.reason) ?? 0) + 1);
  }
  return {
    nonExternalImports,
    percentage,
    partial: files.skipped > 0 || imports.unresolved > 0 || imports.excluded > 0 || result.configurationDiagnostics.length > 0,
    unresolvedReasons: [...unresolved].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
  };
}
