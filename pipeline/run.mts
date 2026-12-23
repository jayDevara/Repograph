import { createRunWorkspace } from "./workspaces.mts";
import type { RunIdentity } from "./workspaces.mts";
import { parseRepository } from "../parser/index.mts";
import { calculateCoverage } from "../parser/coverage.mts";
import { validateParseResult } from "../parser/data.mts";
import type { ParseResult } from "../parser/types.mts";
import { fetchArchive, selectArchive } from "./github.mts";
import type { Repository } from "./github.mts";

export type RunStage = "fetching" | "selecting" | "parsing" | "storing";
export type FailureOutcome = "deleted" | "retained" | "completed" | "superseded" | "absent";

export interface PipelineStore {
  identity?: RunIdentity;
  stage(stage: RunStage, message: string, commitSha?: string): Promise<void>;
  complete(result: ParseResult): Promise<void>;
  fail(stage: RunStage, message: string): Promise<FailureOutcome | void>;
}

export async function runPipeline(repository: Repository, store: PipelineStore): Promise<void> {
  let stage: RunStage = "fetching";
  let workspace: Awaited<ReturnType<typeof createRunWorkspace>> | undefined;
  let finalizationFailed = false;
  let finalizationError: unknown;
  try {
    await store.stage(stage, "Fetching public repository archive.");
    workspace = await createRunWorkspace(store.identity);
    const { archivePath, commitSha } = await fetchArchive(repository, workspace.directory);
    stage = "selecting";
    await workspace.setStage(stage);
    await store.stage(stage, "Extracting the archive for source selection.", commitSha);
    const { directory, skippedFiles } = await selectArchive(archivePath, workspace.directory);
    stage = "parsing";
    await workspace.setStage(stage);
    await store.stage(stage, "Parsing TypeScript and JavaScript imports.");
    const parsed = await parseRepository(directory);
    parsed.root = ".";
    parsed.skippedFiles.push(...skippedFiles);
    parsed.skippedFiles.sort((a, b) => a.path.localeCompare(b.path));
    parsed.coverage = calculateCoverage(parsed.files, parsed.skippedFiles, parsed.imports);
    const result = validateParseResult(parsed);
    stage = "storing";
    await workspace.setStage(stage);
    await store.stage(stage, "Storing parsed files, edges and coverage.");
    await store.complete(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // If the database is unavailable too, fail loudly instead of claiming failure was recorded.
    try { await store.fail(stage, message); }
    catch (error) { finalizationFailed = true; finalizationError = error; throw error; }
  } finally {
    if (workspace) {
      try { await workspace.release(); }
      catch (error) {
        if (finalizationFailed) throw new AggregateError([finalizationError, error], "Database finalization and workspace recovery marker both failed.");
        throw error;
      }
      // Keep a released recovery marker when the database could not be reached.
      if (!finalizationFailed || !store.identity) await workspace.remove();
    }
  }
}
