// Node-only module, shared by the server entry point and the trusted local CLI.
import { env } from "node:process";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "../lib/supabase/database.types.ts";
import type { Repository } from "./github.mts";
import type { FailureOutcome, PipelineStore } from "./run.mts";
import { isAnalysisId } from "../lib/analysis-progress.mts";
import { recoverRunWorkspaces } from "./workspaces.mts";
import type { RunStage } from "./run.mts";

function required(name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in .env.local before running the pipeline.`);
  return value;
}

function toJson(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, toJson(entry)]));
  }
  throw new Error("Parser result contains a value that cannot be stored as JSON.");
}

export function createPipelineWriter(organizationId: string) {
  if (!/^org_[A-Za-z0-9]+$/.test(organizationId)) throw new Error("A valid Clerk organization ID is required.");
  // This is the only constructor using the privileged key. Application reads use the Clerk client.
  const client = createClient<Database>(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(30_000) }) },
  });

  async function finalizeFailure(id: string, runId: string, stage: RunStage, message: string): Promise<FailureOutcome> {
    const { data, error } = await client.rpc("fail_analysis", {
      p_analysis_id: id, p_organization_id: organizationId, p_run_id: runId, p_stage: stage, p_message: message,
    });
    if (error) throw new Error(`Could not finalize failed analysis: ${error.message}`);
    if (!data || typeof data !== "object" || Array.isArray(data) ||
      (data.outcome !== "deleted" && data.outcome !== "retained" && data.outcome !== "completed" && data.outcome !== "superseded" && data.outcome !== "absent")) {
      throw new Error("Database returned an invalid failure cleanup outcome.");
    }
    return data.outcome;
  }

  const recoverWorkspaces = (apply: boolean) => recoverRunWorkspaces(organizationId,
    (identity, stage) => finalizeFailure(identity.analysisId, identity.runId, stage, "The analysis process ended before this run finished."), apply);

  return {
    recoverWorkspaces,
    async reserve(repository: Repository): Promise<{ id: string; runId: string; created: boolean; started: boolean }> {
      // Reconcile confirmed-dead local owners before returning a reservation.
      await recoverWorkspaces(true);
      const { data, error } = await client.rpc("reserve_analysis", {
        p_organization_id: organizationId, p_repository_url: repository.url,
      });
      if (error) throw new Error(`Could not reserve analysis: ${error.message}`);
      if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.id !== "string" || !isAnalysisId(data.id) ||
        typeof data.runId !== "string" || !isAnalysisId(data.runId) || typeof data.created !== "boolean" || typeof data.started !== "boolean") {
        throw new Error("Database returned an invalid analysis reservation.");
      }
      return { id: data.id, runId: data.runId, created: data.created, started: data.started };
    },
    async previewFailures() {
      const { data, error } = await client.rpc("preview_failed_analyses", { p_organization_id: organizationId });
      if (error) throw new Error(`Could not preview failed analyses: ${error.message}`);
      if (!Array.isArray(data)) throw new Error("Invalid cleanup preview.");
      return data.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.id !== "string" || !isAnalysisId(item.id) ||
          typeof item.runId !== "string" || !isAnalysisId(item.runId) || typeof item.repositoryUrl !== "string" ||
          typeof item.hasSnapshot !== "boolean" || typeof item.files !== "number" || typeof item.stage !== "string" || typeof item.message !== "string") {
          throw new Error("Invalid failed analysis cleanup candidate.");
        }
        return { id: item.id, runId: item.runId, repositoryUrl: item.repositoryUrl, hasSnapshot: item.hasSnapshot,
          files: item.files, stage: item.stage, message: item.message };
      });
    },
    async rerun(id: string, expectedRunId: string): Promise<{ id: string; runId: string; started: boolean }> {
      const { data, error } = await client.rpc("rerun_analysis", {
        p_analysis_id: id, p_organization_id: organizationId, p_expected_run_id: expectedRunId,
      });
      if (error) throw new Error(`Could not reserve rerun: ${error.message}`);
      if (!data || typeof data !== "object" || Array.isArray(data) || data.id !== id ||
        typeof data.runId !== "string" || !isAnalysisId(data.runId) || typeof data.started !== "boolean") {
        throw new Error("Database returned an invalid rerun reservation.");
      }
      return { id, runId: data.runId, started: data.started };
    },
    forAnalysis(id: string, runId: string): PipelineStore {
      async function update(values: Database["public"]["Tables"]["analyses"]["Update"]) {
        const { data, error } = await client.from("analyses").update({ ...values, updated_at: new Date().toISOString() })
          .eq("id", id).eq("organization_id", organizationId).eq("run_id", runId)
          .in("status", ["queued", "running"]).select("id").single();
        if (error || !data) throw new Error(`Could not update analysis run: ${error?.message ?? "run replaced or finished"}`);
      }
      return {
        identity: { organizationId, analysisId: id, runId },
        async stage(stage, message, commitSha) {
          await update({ status: "running", stage, stage_message: message, ...(commitSha ? { commit_sha: commitSha } : {}) });
        },
        async complete(result) {
          const { error } = await client.rpc("complete_analysis", {
            p_analysis_id: id, p_organization_id: organizationId, p_run_id: runId, p_result: toJson(result),
          });
          if (error) throw new Error(`Could not store parser result: ${error.message}`);
        },
        async fail(stage, message): Promise<FailureOutcome> {
          return finalizeFailure(id, runId, stage, message);
        },
      };
    },
  };
}
