import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PathResult } from "./path-checker.mts";

export type Recording = "confirmed" | "unconfirmed" | "unavailable" | "not_scored";
export function traceConnection() {
  return {
    endpoint: (process.env.LANGSMITH_ENDPOINT ?? "https://api.smith.langchain.com").replace(/\/$/, ""),
    headers: { "Content-Type": "application/json", "x-api-key": process.env.LANGSMITH_API_KEY ?? "",
      ...(process.env.LANGSMITH_WORKSPACE_ID ? { "x-tenant-id": process.env.LANGSMITH_WORKSPACE_ID } : {}) },
  };
}

// Raw requests prevent SDK batching/retries from escaping this single deadline.
export async function recordPathFeedback(rootId: string, project: string, result: PathResult, options: {
  fetch?: typeof fetch; deadlineMs?: number; enabled?: boolean;
} = {}): Promise<Recording> {
  if (result.score === null) return "not_scored";
  return recordFeedback(rootId, project, { key: "path_grounding", score: result.score, evaluator: result.version,
    comment: JSON.stringify({ status: result.status, violations: result.violations, zeroReferences: result.zeroReferences }) }, options);
}
export async function recordFeedback(rootId: string, project: string, metric: {
  key: string; score: number; evaluator: string; comment: string; sourceRunId?: string; sourceType?: "api" | "model";
}, options: { fetch?: typeof fetch; deadlineMs?: number; enabled?: boolean } = {}): Promise<Recording> {
  if (options.enabled === false || !process.env.LANGSMITH_API_KEY?.trim() || process.env.LANGSMITH_TRACING === "false") return "unavailable";
  const controller = new AbortController();
  const { endpoint, headers } = traceConnection();
  const request = options.fetch ?? fetch;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = async () => {
    async function json(path: string, init?: RequestInit): Promise<unknown> {
      controller.signal.throwIfAborted();
      const response = await request(`${endpoint}${path}`, { ...init, headers, signal: controller.signal });
      if (!response.ok) throw new Error(`Evaluation delivery HTTP ${response.status}`);
      return response.json();
    }
    const projects = z.array(z.object({ id: z.uuid(), name: z.string() })).parse(await json(`/sessions?name=${encodeURIComponent(project)}&limit=1`));
    const session = projects.find((entry) => entry.name === project);
    if (!session) throw new Error("Explanation project identity unavailable.");
    const id = randomUUID();
    await json("/feedback", { method: "POST", body: JSON.stringify({ id, run_id: rootId, session_id: session.id,
      key: metric.key, score: metric.score, feedback_source: { type: metric.sourceType ?? "api", metadata: {
        evaluator: metric.evaluator, ...(metric.sourceRunId ? { __run: { run_id: metric.sourceRunId } } : {}) } },
      comment: metric.comment }) });
    const confirmed = z.object({ id: z.uuid(), run_id: z.uuid(), key: z.string(), score: z.number() })
      .parse(await json(`/feedback/${id}`));
    if (confirmed.id !== id || confirmed.run_id !== rootId || confirmed.key !== metric.key || confirmed.score !== metric.score) {
      throw new Error("Evaluation confirmation identity mismatch.");
    }
    return "confirmed" as const;
  };
  try {
    return await Promise.race([work(), new Promise<"unconfirmed">((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve("unconfirmed"); }, Math.min(options.deadlineMs ?? 2000, 2000));
    })]);
  } catch (error) {
    console.error("Path feedback recording unconfirmed:", error instanceof Error ? error.message : "delivery failed");
    return "unconfirmed";
  } finally { if (timer) clearTimeout(timer); controller.abort(); }
}
