import { UnsupportedParseResultError, validateParseResult } from "../parser/data.mts";
import type { ParseResult } from "../parser/types.mts";
import { isAnalysisId, isAnalysisStage } from "./analysis-progress.mts";
import type { AnalysisStage } from "./analysis-progress.mts";

interface StoredAnalysisInfo {
  id: string;
  runId: string;
  repositoryUrl: string;
  stage: AnalysisStage;
  message: string;
}

export type StoredAnalysisMap = StoredAnalysisInfo & (
  | { ready: false; reason: "unfinished" | "unsupported-result" }
  | { ready: true; commitSha: string; result: ParseResult }
);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeStoredAnalysisMap(value: unknown): StoredAnalysisMap | null {
  if (value === null) return null;
  if (!record(value) || typeof value.id !== "string" || !isAnalysisId(value.id) ||
    typeof value.runId !== "string" || !isAnalysisId(value.runId) ||
    typeof value.repositoryUrl !== "string" || !/^https:\/\/github\.com\/[a-z\d-]+\/[a-z\d_.-]+$/i.test(value.repositoryUrl) ||
    !isAnalysisStage(value.stage) || typeof value.message !== "string" || !value.message.trim()) {
    throw new Error("Invalid stored analysis metadata.");
  }
  const info: StoredAnalysisInfo = { id: value.id, runId: value.runId, repositoryUrl: value.repositoryUrl, stage: value.stage, message: value.message };
  if (value.stage !== "completed") return { ...info, ready: false, reason: "unfinished" };
  if (value.status !== "completed" || typeof value.commitSha !== "string" || !/^[a-f\d]{40}$/.test(value.commitSha)) {
    throw new Error("Completed analysis is missing a valid status or commit SHA.");
  }
  // A missing row, truncated graph or mismatched metadata must never become a plausible map.
  try {
    const result = validateParseResult(value.result);
    return { ...info, ready: true, commitSha: value.commitSha, result };
  } catch (error) {
    if (error instanceof UnsupportedParseResultError) {
      return { ...info, ready: false, reason: "unsupported-result", message: error.message };
    }
    throw error;
  }
}
