import { Client } from "langsmith";
import { traceable, getCurrentRunTree } from "langsmith/traceable";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { EXPLANATION_MODEL, EXPLANATION_PROJECT } from "./ai-client.mts";
import { generateExplanation, generatorInput } from "./explanation-generation.mts";
import { evaluateProse } from "./explanation-evaluation.mts";
import { recordPathFeedback } from "./path-feedback.mts";
import type { PathEvidence, PathResult } from "./path-checker.mts";
import type { Explanation } from "./explanation-data.mts";
import { hash, explanationInstructions } from "./explanation-context.mts";
import type { ExplanationContext, sourceSummary } from "./explanation-context.mts";

export interface ExplanationStore {
  read: (key: string) => Promise<Explanation | null>;
  write: (key: string, value: Explanation) => Promise<void>;
}
export interface ExplanationSources {
  staleness: () => Promise<string | null>;
  contextSources: () => Promise<ReturnType<typeof sourceSummary>[]>;
}

export function tracingStatus() {
  if (!process.env.LANGSMITH_API_KEY?.trim()) return "Tracing unconfigured: set LANGSMITH_API_KEY in .env.local.";
  if (process.env.LANGSMITH_TRACING === "false") return "Tracing disabled by LANGSMITH_TRACING=false.";
  return `Tracing configured · ${EXPLANATION_PROJECT}`;
}

export async function explain(context: ExplanationContext, store: ExplanationStore, sources: ExplanationSources,
  evidence: PathEvidence = { allowed: [...context.files.map((file) => file.path), ...(context.target.kind === "module" ? [context.target.id] : [])], external: [], routes: [] }) {
  let tracingFailed = false;
  let rootId: string | undefined;
  let evaluation: PathResult | undefined;
  const enabled = Boolean(process.env.LANGSMITH_API_KEY?.trim()) && process.env.LANGSMITH_TRACING !== "false";
  const client = enabled ? new Client({ timeout_ms: 10000, callerOptions: { maxRetries: 0 },
    fetchImplementation: async (input, init) => {
      try {
        const response = await fetch(input, init);
        if (!response.ok) tracingFailed = true;
        return response;
      } catch (error) { tracingFailed = true; throw error; }
    },
  }) : undefined;
  const run = traceable(async (identity: ExplanationContext["identity"]) => {
    if (enabled) rootId = getCurrentRunTree().id;
    function checked<T extends { value: Explanation | null; cacheHit: boolean; stale: string | null }>(result: T): T {
      if (result.value) evaluation = evaluateProse(result.value.explanation, evidence);
      if (enabled) getCurrentRunTree().metadata = { ...getCurrentRunTree().metadata,
        path_evidence: evidence, path_evaluation: evaluation ?? null,
        delivery_group: result.cacheHit ? result.stale ? "stale_cache" : "fresh_cache" : result.value ? "generated" : "no_prose" };
      return result;
    }
    const key = hash(JSON.stringify({ model: EXPLANATION_MODEL, instructions: explanationInstructions, identity }));
    // Both classification and prose share a content/context key. Cache lookup is
    // deliberately inside this run, including the zero-model-call hit path.
    const cached = await store.read(key);
    if (enabled) getCurrentRunTree().metadata = { ...getCurrentRunTree().metadata, cache_hit: Boolean(cached) };
    const stale = await sources.staleness();
    if (cached || stale) {
      if (enabled) getCurrentRunTree().metadata = { ...getCurrentRunTree().metadata,
        usage_metadata: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } };
      return checked({ value: cached, cacheHit: Boolean(cached), stale });
    }
    if (!process.env.OPENROUTER_API_KEY?.trim()) throw new Error("Set OPENROUTER_API_KEY in .env.local before using Explain.");
    const summaries = await sources.contextSources();
    const value = await generateExplanation(generatorInput(context, summaries), { client });
    await store.write(key, value);
    return checked({ value, cacheHit: false, stale: null });
  }, { name: "repograph.explain", run_type: "chain", client, project_name: EXPLANATION_PROJECT,
    tracingEnabled: enabled, metadata: { model: EXPLANATION_MODEL, target: context.target } });
  try {
    const result = await run(context.identity);
    await awaitAllCallbacks().catch(() => { tracingFailed = true; });
    await client?.awaitPendingTraceBatches().catch(() => { tracingFailed = true; });
    const recording = evaluation ? await recordPathFeedback(rootId ?? "", EXPLANATION_PROJECT, evaluation,
      { enabled: enabled && !tracingFailed && Boolean(rootId) }) : "not_scored";
    const diagnostic = !evaluation ? "No prose: no path score." : evaluation.status === "checker_error" ? "Path evaluation unavailable."
      : `Path evaluation ${evaluation.status} (local); recording ${recording}.`;
    if (recording === "unconfirmed" || recording === "unavailable") console.error(diagnostic);
    return { ...result, model: EXPLANATION_MODEL,
      tracing: `${tracingFailed ? "Tracing delivery failed. The explanation is still available; check the server log and LangSmith configuration." : tracingStatus()} ${diagnostic}` };
  } finally {
    await awaitAllCallbacks().catch(() => { tracingFailed = true; });
    await client?.awaitPendingTraceBatches().catch(() => { tracingFailed = true; });
  }
}
