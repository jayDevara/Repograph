import type { Coverage, ImportCounts, ImportOutcome, ParsedFile, SkippedFile } from "./types.mts";

function emptyCounts(): ImportCounts {
  return { total: 0, resolved: 0, external: 0, excluded: 0, unresolved: 0 };
}

export function calculateCoverage(
  files: readonly ParsedFile[],
  skipped: readonly SkippedFile[],
  imports: readonly ImportOutcome[],
): Coverage {
  const coverage: Coverage = {
    files: {
      found: files.length + skipped.length,
      parsed: files.length,
      skipped: skipped.length,
      byReason: {
        "excluded-directory": 0,
        "unsupported-extension": 0,
        "symbolic-link": 0,
        "read-error": 0,
        "syntax-error": 0,
      },
    },
    modules: new Set(files.map((file) => file.module)).size,
    imports: emptyCounts(),
    byKind: { import: emptyCounts(), "re-export": emptyCounts(), "dynamic-import": emptyCounts() },
  };
  for (const file of skipped) coverage.files.byReason[file.reason]++;
  for (const entry of imports) {
    coverage.imports.total++;
    coverage.imports[entry.status]++;
    coverage.byKind[entry.kind].total++;
    coverage.byKind[entry.kind][entry.status]++;
  }
  return coverage;
}
