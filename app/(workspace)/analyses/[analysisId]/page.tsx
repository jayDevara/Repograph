import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AnalysisProgressPage } from "@/components/analysis-progress-page";
import { AnalysisUnavailable } from "@/components/analysis-unavailable";
import { AnalysisRealtimeProvider } from "@/components/analysis-realtime";
import { readAnalysisSummary } from "@/lib/analyses";
import { analysisMapPath, analysisProgressPath } from "@/lib/analysis-progress.mts";

interface AnalysisPageProps {
  params: Promise<{ analysisId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function Analysis({ params, searchParams }: AnalysisPageProps) {
  const { orgId } = await auth.protect();
  if (!orgId) redirect("/");
  const { analysisId } = await params;
  const { run } = await searchParams;
  const analysis = await readAnalysisSummary(analysisId);
  if (!analysis) return <AnalysisUnavailable />;
  if (run !== analysis.runId) redirect(analysisProgressPath(analysis.id, analysis.runId));
  if (analysis.stage === "completed") redirect(analysisMapPath(analysis.id, analysis.runId));
  return <AnalysisRealtimeProvider key={`${orgId}:${analysis.id}:${analysis.runId}`} organizationId={orgId}><AnalysisProgressPage analysis={analysis} /></AnalysisRealtimeProvider>;
}

export default function AnalysisPage(props: AnalysisPageProps) {
  return <Suspense fallback={<main id="main-content" className="workspace-content"><p role="status" className="muted">Loading analysis…</p></main>}><Analysis {...props} /></Suspense>;
}
