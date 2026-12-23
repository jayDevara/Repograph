import { createPipelineWriter } from "../pipeline/writer.mts";
import { isWorkingStage } from "../lib/analysis-progress.mts";

const [option, organizationId, mode, ...extra] = process.argv.slice(2);
if (option !== "--organization" || !organizationId || (mode && mode !== "--apply") || extra.length) {
  throw new Error("Usage: cleanup:failures --organization org_... [--apply]. Default: preview, maximum 50 candidates.");
}
const writer = createPipelineWriter(organizationId);
const workspaces = await writer.recoverWorkspaces(mode === "--apply");
for (const workspace of workspaces) console.log(`Abandoned workspace ${workspace.runId}: ${workspace.removed ? "removed" : "eligible for cleanup"}`);
const candidates = await writer.previewFailures();
for (const candidate of candidates) {
  console.log(`${candidate.repositoryUrl}: ${candidate.hasSnapshot ? "retain previous snapshot" : "delete failed attempt"}; ${candidate.files} stored files; run ${candidate.runId}`);
  if (mode === "--apply") {
    if (!isWorkingStage(candidate.stage)) throw new Error("Invalid failure stage in cleanup preview.");
    const outcome = await writer.forAnalysis(candidate.id, candidate.runId).fail(candidate.stage, candidate.message);
    console.log(`Cleanup outcome: ${outcome}`);
  }
}
console.log(`${candidates.length} candidates ${mode === "--apply" ? "processed" : "previewed"}. Each cleanup rechecks the current run and committed snapshot.`);
