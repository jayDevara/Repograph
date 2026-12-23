import type { ParseResult } from "@/parser/types.mts";
import { summarizeMapCoverage } from "@/lib/map-coverage.mts";
import "./coverage-banner.css";

export function CoverageBanner({ result }: { result: ParseResult }) {
  const { coverage, configurationDiagnostics } = result;
  const summary = summarizeMapCoverage(result);
  const skippedReasons = Object.entries(coverage.files.byReason).filter(([, count]) => count > 0);
  const state = coverage.files.parsed === 0 ? "No parsed files" : summary.partial ? "Partial graph" : "No reported gaps";

  return <details className="coverage-banner">
    <summary>
      <strong>{state}</strong>
      <span className="coverage-figure">{summary.percentage === null ? "N/A" : `${summary.percentage}%`} import resolution</span>
      <span>{coverage.files.skipped} skipped files</span>
      <span>{coverage.imports.unresolved} unresolved imports</span>
    </summary>
    <div className="coverage-details" role="region" aria-label="Parser coverage details" tabIndex={0}>
      <p>{summary.percentage === null
        ? "No non-external imports were found in parsed files."
        : `${coverage.imports.resolved} of ${summary.nonExternalImports} non-external imports resolved.`}
        {" "}External imports ({coverage.imports.external}) are excluded from this percentage.</p>
      <p>Only resolved imports are drawn. Skipped files may contain additional imports.</p>
      <div className="coverage-breakdown">
        <section aria-labelledby="coverage-files-heading">
          <h2 id="coverage-files-heading">Skipped files: {coverage.files.skipped}</h2>
          <p>{coverage.files.parsed} of {coverage.files.found} discovered files parsed.</p>
          {skippedReasons.length > 0 && <ul>{skippedReasons.map(([reason, count]) =>
            <li key={reason}>{reason.replaceAll("-", " ")}: {count}</li>)}</ul>}
        </section>
        <section aria-labelledby="coverage-imports-heading">
          <h2 id="coverage-imports-heading">Unresolved imports: {coverage.imports.unresolved}</h2>
          <p>Imports targeting skipped files: {coverage.imports.excluded}. These lower the import-resolution percentage.</p>
          {summary.unresolvedReasons.length > 0 && <ul>{summary.unresolvedReasons.map(([reason, count]) =>
            <li key={reason}>{reason.replaceAll("-", " ")}: {count}</li>)}</ul>}
        </section>
        {configurationDiagnostics.length > 0 && <section aria-labelledby="coverage-configuration-heading">
          <h2 id="coverage-configuration-heading">Configuration diagnostics: {configurationDiagnostics.length}</h2>
          <ul>{configurationDiagnostics.map((entry, index) =>
            <li key={`${entry.path}:${index}`}><code>{entry.path}</code>: {entry.detail}</li>)}</ul>
        </section>}
      </div>
    </div>
  </details>;
}
