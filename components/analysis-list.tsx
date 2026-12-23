import { AnalysisHistory } from "@/components/analysis-history";
import { listAnalyses } from "@/lib/analyses";

export async function AnalysisList() {
  let result;
  try { result = await listAnalyses(); }
  catch {
    return <section className="analyses-section" aria-label="Analysis history"><div className="analyses-message" role="alert"><h2>Analyses could not be loaded</h2><p className="muted">Reload the page to try again.</p></div></section>;
  }
  return <AnalysisHistory analyses={result.analyses} hasMore={result.hasMore} />;
}
