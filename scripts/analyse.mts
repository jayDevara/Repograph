import { githubRepository } from "../pipeline/github.mts";
import { runPipeline } from "../pipeline/run.mts";
import { createPipelineWriter } from "../pipeline/writer.mts";

async function main() {
  const [url, option, organizationId, ...extra] = process.argv.slice(2);
  if (!url || option !== "--organization" || !organizationId || extra.length) {
    throw new Error("Usage: pnpm analyse https://github.com/owner/repository --organization org_... (trusted local administrator only)");
  }
  const repository = githubRepository(url);
  const writer = createPipelineWriter(organizationId);
  const reservation = await writer.reserve(repository);
  console.log(`Analysis: ${reservation.id}${reservation.started ? "" : " (existing; not rerun)"}`);
  if (!reservation.started) return;
  const store = writer.forAnalysis(reservation.id, reservation.runId);
  await runPipeline(repository, {
    identity: store.identity,
    async stage(stage, message, commitSha) {
      await store.stage(stage, message, commitSha);
      console.log(`${stage}: ${message}${commitSha ? ` Commit: ${commitSha}` : ""}`);
    },
    async complete(result) {
      await store.complete(result);
      console.log(`completed: ${result.files.length} files; ${result.edges.length} edges; ${result.coverage.imports.unresolved} unresolved imports; ${result.coverage.files.skipped} skipped files.`);
    },
    async fail(stage, message) {
      const outcome = await store.fail(stage, message);
      if (outcome === "completed") { console.log("Storage already committed successfully."); return outcome; }
      console.error(`failed (${stage}): ${message}`);
      process.exitCode = 1;
      return outcome;
    },
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
