"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readAnalysisSummary } from "@/lib/analyses";
import { analysisProgressPath, isAnalysisId } from "@/lib/analysis-progress.mts";
import { createPipelineWriter, githubRepository, scheduleAnalysisRun } from "@/lib/pipeline";

export async function rerunAnalysis(_previous: { error: string }, formData: FormData): Promise<{ error: string }> {
  const { orgId } = await auth.protect();
  if (!orgId) return { error: "Select an organization before rerunning an analysis." };
  const id = formData.get("analysisId");
  const expectedRunId = formData.get("runId");
  if (typeof id !== "string" || !isAnalysisId(id) || typeof expectedRunId !== "string" || !isAnalysisId(expectedRunId)) {
    return { error: "Invalid analysis. Reload the page and try again." };
  }
  let progressPath = analysisProgressPath(id, expectedRunId);
  try {
    // RLS authorizes the read. Neither the repository nor the organization comes
    // from the form, and the writer independently scopes the reservation.
    const analysis = await readAnalysisSummary(id);
    if (!analysis) return { error: "This analysis is unavailable in the active organization." };
    const repository = githubRepository(analysis.repositoryUrl);
    const writer = createPipelineWriter(orgId);
    const reservation = await writer.rerun(id, expectedRunId);
    progressPath = analysisProgressPath(id, reservation.runId);
    // Clear prefetched completed pages before returning to live progress.
    revalidatePath(`/analyses/${id}`);
    revalidatePath(`/analyses/${id}/map`);
    if (reservation.started) await scheduleAnalysisRun(repository, writer.forAnalysis(id, reservation.runId));
  } catch (error) {
    console.error("Could not start analysis rerun:", error);
    return { error: "Could not start the rerun. Reload the page and try again." };
  }
  redirect(progressPath);
}
