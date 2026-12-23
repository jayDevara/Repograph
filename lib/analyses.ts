import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isAnalysisId, isAnalysisStage, isWorkingStage } from "@/lib/analysis-progress.mts";
import type { AnalysisProgress, AnalysisSummary } from "@/lib/analysis-progress.mts";

function progress(row: { id: string; run_id: string; stage: string; stage_message: string; updated_at: string; failed_stage: string | null; commit_sha: string | null }): AnalysisProgress {
  if (!isAnalysisId(row.run_id) || !isAnalysisStage(row.stage) || (row.failed_stage !== null && !isWorkingStage(row.failed_stage)) || !Number.isFinite(Date.parse(row.updated_at))) {
    throw new Error("Analysis has invalid progress data.");
  }
  return { id: row.id, runId: row.run_id, stage: row.stage, message: row.stage_message, updatedAt: row.updated_at,
    failedStage: row.failed_stage, commitSha: row.commit_sha, checkedAt: Date.now() };
}

export async function listAnalyses() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("analysis_history")
    .select("id, run_id, stage, stage_message, updated_at, failed_stage, commit_sha, created_at, repository_url")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(51);

  if (error) {
    console.error("Could not load analyses:", error.code, error.message);
    throw new Error("Could not load analyses.");
  }

  const analyses: AnalysisSummary[] = data.slice(0, 50).map((row) => ({
    ...progress(row), repositoryUrl: row.repository_url, createdAt: row.created_at,
  }));
  return { analyses, hasMore: data.length > 50 };
}

export async function readAnalysisProgress(id: string): Promise<AnalysisProgress | null> {
  const supabase = await createServerSupabaseClient();
  if (!isAnalysisId(id)) return null;
  const { data, error } = await supabase.from("analyses")
    .select("id, run_id, stage, stage_message, updated_at, failed_stage, commit_sha").eq("id", id).maybeSingle();
  if (error) {
    console.error("Could not load analysis progress:", error.code, error.message);
    throw new Error("Could not load analysis progress.");
  }
  return data ? progress(data) : null;
}

export async function readAnalysisSummary(id: string): Promise<AnalysisSummary | null> {
  const supabase = await createServerSupabaseClient();
  if (!isAnalysisId(id)) return null;
  const { data, error } = await supabase.from("analyses")
    .select("id, run_id, stage, stage_message, updated_at, failed_stage, commit_sha, created_at, projects!inner(repository_url)")
    .eq("id", id).maybeSingle();
  if (error) {
    console.error("Could not load the analysis:", error.code, error.message);
    throw new Error("Could not load the analysis.");
  }
  return data ? { ...progress(data), repositoryUrl: data.projects.repository_url, createdAt: data.created_at } : null;
}
