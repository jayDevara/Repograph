import "server-only";
import { after } from "next/server";
import { runPipeline } from "../pipeline/run.mts";
import type { PipelineStore } from "../pipeline/run.mts";
import type { Repository } from "../pipeline/github.mts";
export { createPipelineWriter } from "../pipeline/writer.mts";
export { githubRepository, RepositoryUrlError } from "../pipeline/github.mts";
export { runPipeline } from "../pipeline/run.mts";

export async function scheduleAnalysisRun(repository: Repository, store: PipelineStore) {
  try {
    after(async () => {
      try { await runPipeline(repository, store); }
      catch (error) { console.error("Pipeline could not record its final state:", error); }
    });
  } catch (error) {
    await store.fail("fetching", "Could not schedule the repository run.");
    throw error;
  }
}
