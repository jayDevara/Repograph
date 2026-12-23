import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CoverageBanner } from "@/components/map/coverage-banner";
import { RepositoryMap } from "@/components/map/repository-map";
import { RerunAnalysis } from "@/components/rerun-analysis";
import { AnalysisUnavailable } from "@/components/analysis-unavailable";
import { readStoredAnalysisMap } from "@/lib/stored-analysis";
import { analysisMapPath, analysisProgressPath } from "@/lib/analysis-progress.mts";
import { readExplanationRoles } from "@/lib/explanation-store";
import { tracingStatus } from "@/lib/explain.mts";

interface AnalysisMapPageProps {
  params: Promise<{ analysisId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function StoredMap({ params, searchParams }: AnalysisMapPageProps) {
  const { orgId, userId } = await auth.protect();
  if (!orgId || !userId) redirect("/");
  const { analysisId } = await params;
  const { run } = await searchParams;
  const analysis = await readStoredAnalysisMap(analysisId);
  if (!analysis) return <AnalysisUnavailable />;
  // Rerunning invalidates this page while its URL may still name the old run.
  // Check readiness before canonicalising the map URL to the current run.
  if (!analysis.ready) {
    if (analysis.reason === "unsupported-result") {
      return <main id="main-content" className="workspace-content">
        <Link href="/">← Analyses</Link>
        <section className="analyses-message">
          <h1>Analysis needs to be rerun</h1>
          <p className="muted">{analysis.message}</p>
          <RerunAnalysis analysisId={analysis.id} runId={analysis.runId} />
        </section>
      </main>;
    }
    redirect(analysisProgressPath(analysis.id, analysis.runId));
  }
  if (run !== analysis.runId) redirect(analysisMapPath(analysis.id, analysis.runId));
  const { result } = analysis;
  const repositoryName = analysis.repositoryUrl.replace("https://github.com/", "");
  return <main key={`${orgId}:${userId}:${analysis.id}:${analysis.runId}`} id="main-content" className="stored-explorer" aria-label={`Repository map for ${repositoryName}`}>
    <CoverageBanner result={result} />
    <div className="canvas-shell-viewport">
      <div className="canvas-shell">
        <RepositoryMap analysisId={analysis.id} runId={analysis.runId}
          tracing={tracingStatus()} inferredRoles={await readExplanationRoles(analysis.id)} files={result.files} edges={result.edges}
          adapter={result.adapter} roles={result.roles} routes={result.routes}
          repositoryName={repositoryName} repositoryUrl={analysis.repositoryUrl} commit={analysis.commitSha}>
          <section className="map-analysis-info" aria-label="Stored analysis">
            <Link href="/">← Analyses</Link>
            <dl><dt>Commit</dt><dd><code>{analysis.commitSha}</code></dd></dl>
            <RerunAnalysis analysisId={analysis.id} runId={analysis.runId} />
          </section>
        </RepositoryMap>
      </div>
    </div>
  </main>;
}

export default function AnalysisMapPage(props: AnalysisMapPageProps) {
  return <Suspense fallback={<main id="main-content" className="workspace-content"><p className="muted" role="status">Loading stored repository map…</p></main>}><StoredMap {...props} /></Suspense>;
}
