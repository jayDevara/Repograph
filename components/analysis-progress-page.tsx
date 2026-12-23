"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAnalysisProgress, useStaleAnalysis } from "@/components/analysis-realtime";
import { analysisMapPath, stageLabels, workingStages } from "@/lib/analysis-progress.mts";
import type { AnalysisSummary } from "@/lib/analysis-progress.mts";
import { RerunAnalysis } from "@/components/rerun-analysis";
import { RepositoryForm } from "@/components/repository-form";
import { AnalysisUnavailable } from "@/components/analysis-unavailable";

export function AnalysisProgressPage({ analysis }: { analysis: AnalysisSummary }) {
  const router = useRouter();
  const { progress, unavailable, connection, reconnect } = useAnalysisProgress(analysis);
  const stale = useStaleAnalysis(progress);
  const mapPath = analysisMapPath(analysis.id, progress.runId);
  useEffect(() => {
    // Replace progress in history so Back returns to the dashboard.
    if (progress.stage === "completed") router.replace(mapPath);
  }, [progress.stage, mapPath, router]);
  if (unavailable && progress.stage !== "failed") return <AnalysisUnavailable />;
  const current = progress.stage === "failed" ? progress.failedStage : progress.stage;
  const currentIndex = workingStages.findIndex((stage) => stage === current);
  const repository = analysis.repositoryUrl.replace("https://github.com/", "");
  return (
    <main id="main-content" className="workspace-content progress-page">
      <Link className="back-link" href="/">← Analyses</Link>
      <div className="progress-heading">
        <h1>Repository analysis</h1>
        <p><a href={analysis.repositoryUrl} target="_blank" rel="noopener noreferrer"><code>{repository}</code></a></p>
      </div>
      <div className="progress-live-status muted" role="status">
        {unavailable ? "Failed attempt removed" : connection === "live" ? "Live updates connected" : connection === "disconnected" ? "Live updates disconnected. The stage may be out of date." : "Connecting live updates…"}
        {!unavailable && connection === "disconnected" && <button type="button" onClick={reconnect}>Reconnect</button>}
      </div>
      <ol className="pipeline-stages" aria-label="Analysis stages">
        {workingStages.map((stage, index) => {
          const done = progress.stage === "completed" || (currentIndex > index);
          const active = stage === current;
          return <li key={stage} data-active={active} data-done={done} data-failed={active && progress.stage === "failed"} aria-current={active ? "step" : undefined}>
            <span className="pipeline-stage-number" aria-hidden="true">{done ? "✓" : index + 1}</span>
            <span>{stageLabels[stage]}<span className="visually-hidden">{done ? ": complete" : active ? progress.stage === "failed" ? ": failed" : ": current" : ": waiting"}</span></span>
          </li>;
        })}
      </ol>
      <section className="progress-message" aria-labelledby="progress-stage-heading" aria-live="polite" aria-atomic="true">
        <h2 id="progress-stage-heading">{stale ? "Run may have stopped" : progress.stage === "completed" ? "Analysis completed" : progress.stage === "failed" ? "Analysis failed" : stageLabels[progress.stage]}</h2>
        <p className={progress.stage === "failed" ? "form-error" : "muted"}>{progress.message}</p>
        {stale && <p className="stale-explanation">No stage update for at least 5 minutes. The last recorded stage is {stageLabels[progress.stage].toLowerCase()}. This run may have stopped.</p>}
      </section>
      {progress.commitSha && <dl className="analysis-metadata"><dt>Commit</dt><dd><code>{progress.commitSha}</code></dd></dl>}
      {progress.stage === "completed" && <p className="progress-complete-note" role="status">Opening repository map… <Link href={mapPath} replace>Open repository map →</Link></p>}
      {progress.stage === "failed" && <><p className="progress-complete-note muted">This failed attempt is hidden from the dashboard. Submit the repository again to retry.</p><RepositoryForm initialUrl={analysis.repositoryUrl} /></>}
      {stale && <RerunAnalysis key={progress.runId} analysisId={analysis.id} runId={progress.runId} />}
    </main>
  );
}
