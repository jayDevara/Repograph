import { z } from "zod";
import type { Client } from "langsmith";
import { EXPLANATION_PROJECT } from "../lib/ai-client.mts";
import { explanationSchema } from "../lib/explanation-data.mts";
import { evidenceSchema } from "./data.mts";
import { evaluateProse } from "../lib/explanation-evaluation.mts";
import { trafficGroups } from "./report.mts";
import type { Recording } from "../lib/path-feedback.mts";
import type { PathResult } from "../lib/path-checker.mts";
import { PATH_EVALUATOR_VERSION } from "../lib/path-checker.mts";

export function absentPathControl(text: string, evidence: z.infer<typeof evidenceSchema>) {
  const original = evaluateProse(text, evidence);
  let absent = "__eval_definitely_absent__.ts";
  while (evidence.allowed.includes(absent) || original.violations.includes(absent)) absent = `_${absent}`;
  const copied = evaluateProse(`${text}\nUses \`${absent}\`.`, evidence);
  return { spelling: absent, additionalDistinctViolations: copied.violations.length - original.violations.length,
    passed: copied.violations.length === original.violations.length + 1 };
}
export async function inspectTraffic(client: Client) {
  const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), rows: { group: string; path?: PathResult; recording?: Recording }[] = [];
  const unevaluable: string[] = [], controls = [];
  let noProse = 0, generationErrors = 0, roots = 0;
  for await (const raw of client.listRuns({ projectName: EXPLANATION_PROJECT, isRoot: true, runType: "chain", order: "desc",
    startTime: start, filter: 'eq(name, "repograph.explain")', limit: 100 })) {
    if (++roots > 100) throw new Error("Traffic query exceeded its stated limit.");
    const run = z.object({ id: z.uuid(), error: z.string().nullable().optional(), outputs: z.unknown(),
      extra: z.object({ metadata: z.record(z.string(), z.unknown()).optional() }).nullable().optional() }).parse(raw);
    if (run.error) { generationErrors++; continue; }
    const output = z.object({ value: explanationSchema.nullable(), cacheHit: z.boolean(), stale: z.string().nullable() }).safeParse(run.outputs);
    if (!output.success) { unevaluable.push(run.id); continue; }
    if (!output.data.value) { noProse++; continue; }
    const group = output.data.cacheHit ? output.data.stale ? "stale_cache" : "fresh_cache" : "generated";
    const evidence = evidenceSchema.safeParse(run.extra?.metadata?.path_evidence);
    const recorded = z.object({ version: z.literal(PATH_EVALUATOR_VERSION) }).safeParse(run.extra?.metadata?.path_evaluation);
    if (!evidence.success || !recorded.success) { unevaluable.push(run.id); rows.push({ group }); continue; }
    const path = evaluateProse(output.data.value.explanation, evidence.data);
    let recording: Recording = path.score === null ? "not_scored" : "unconfirmed";
    for await (const raw of client.listFeedback({ runIds: [run.id], feedbackKeys: ["path_grounding"], feedbackSourceTypes: ["api"] })) {
      const feedback = z.object({ run_id: z.uuid(), key: z.literal("path_grounding"), score: z.number().nullable() }).parse(raw);
      if (feedback.run_id === run.id && feedback.score === path.score && path.score !== null) recording = "confirmed";
    }
    rows.push({ group, path, recording });
    const control = absentPathControl(output.data.value.explanation, evidence.data);
    controls.push({ id: run.id, ...control });
    if (!control.passed) process.exitCode = 1;
  }
  return { scope: { project: EXPLANATION_PROJECT, latestRootsAtMost: 100, since: start.toISOString(), days: 7, inspected: roots },
    groups: trafficGroups(rows), noProse, generationErrors, unevaluable, controls };
}
