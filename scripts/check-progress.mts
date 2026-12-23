import assert from "node:assert/strict";
import { analysisMapPath, analysisProgressPath, analysisStages, isAnalysisId, isStale, readProgressEvent, staleAfterMs } from "../lib/analysis-progress.mts";

for (const stage of analysisStages) {
  assert.deepEqual(readProgressEvent({ stage, message: "Stage message", id: "transport-event-id" }), { stage, message: "Stage message" });
}
for (const value of [null, [], {}, { stage: "invented", message: "text" }, { stage: "parsing", message: " " }, { stage: "failed", message: 1 }]) {
  assert.equal(readProgressEvent(value), null);
}
assert.equal(isAnalysisId("14753e25-ec01-4d3d-ba58-31b8ccd8d978"), true);
assert.equal(isAnalysisId("not-an-analysis"), false);
const updatedAt = "2026-11-27T18:00:00Z";
const updated = Date.parse(updatedAt);
for (const stage of ["queued", "fetching", "selecting", "parsing", "storing"] as const) {
  assert.equal(isStale({ stage, updatedAt }, updated + staleAfterMs - 1), false);
  assert.equal(isStale({ stage, updatedAt }, updated + staleAfterMs), true);
}
for (const stage of ["completed", "failed"] as const) assert.equal(isStale({ stage, updatedAt }, updated + staleAfterMs * 100), false);
const id = "14753e25-ec01-4d3d-ba58-31b8ccd8d978";
const oldRun = "24753e25-ec01-4d3d-ba58-31b8ccd8d978";
const newRun = "34753e25-ec01-4d3d-ba58-31b8ccd8d978";
for (const path of [analysisProgressPath, analysisMapPath]) {
  const previous = new URL(path(id, oldRun), "http://localhost");
  const next = new URL(path(id, newRun), "http://localhost");
  assert.equal(previous.pathname, next.pathname, "Reruns must keep the same analysis route.");
  assert.notEqual(previous.href, next.href, "Reruns must not reuse a previous run's cached navigation.");
  assert.equal(next.searchParams.get("run"), newRun);
}
console.log("Progress checks passed: stage payload validation, analysis IDs, five-minute stale boundary, terminal states and per-run navigation cache identity.");
