export const analysisStages = ["queued", "fetching", "selecting", "parsing", "storing", "completed", "failed"] as const;
export type AnalysisStage = typeof analysisStages[number];
export type WorkingStage = "fetching" | "selecting" | "parsing" | "storing";
export const workingStages: readonly WorkingStage[] = ["fetching", "selecting", "parsing", "storing"];
export const stageLabels: Record<AnalysisStage, string> = {
  queued: "Queued", fetching: "Fetching", selecting: "Selecting", parsing: "Parsing",
  storing: "Storing", completed: "Completed", failed: "Failed",
};
export const staleAfterMs = 5 * 60 * 1000;

export interface AnalysisProgress {
  id: string;
  runId: string;
  stage: AnalysisStage;
  message: string;
  updatedAt: string;
  failedStage: WorkingStage | null;
  commitSha: string | null;
  checkedAt: number;
}

export interface AnalysisSummary extends AnalysisProgress {
  repositoryUrl: string;
  createdAt: string;
}

export function isAnalysisId(value: string): boolean {
  return /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value);
}

// Reruns share an analysis ID. Give each run its own router-cache identity so a
// completed redirect or map from a previous run cannot replace fresh progress.
export function analysisProgressPath(id: string, runId: string): string {
  return `/analyses/${id}?run=${runId}`;
}

export function analysisMapPath(id: string, runId: string): string {
  return `/analyses/${id}/map?run=${runId}`;
}

export function isAnalysisStage(value: unknown): value is AnalysisStage {
  return analysisStages.some((stage) => stage === value);
}

export function isWorkingStage(value: unknown): value is WorkingStage {
  return workingStages.some((stage) => stage === value);
}

export function isUnfinished(stage: AnalysisStage): boolean {
  return stage !== "completed" && stage !== "failed";
}

export function isStale(progress: Pick<AnalysisProgress, "stage" | "updatedAt">, now: number): boolean {
  return isUnfinished(progress.stage) && now >= Date.parse(progress.updatedAt) + staleAfterMs;
}

export function readProgressEvent(value: unknown): { stage: AnalysisStage; message: string } | null {
  if (!value || typeof value !== "object" || !("stage" in value) || !("message" in value) ||
    !isAnalysisStage(value.stage) || typeof value.message !== "string" || !value.message.trim()) return null;
  return { stage: value.stage, message: value.message };
}
