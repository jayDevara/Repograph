import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { traceable, getCurrentRunTree } from "langsmith/traceable";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import type { Client } from "langsmith";
import { generateExplanation, validateExplanation } from "../lib/explanation-generation.mts";
import { evaluateProse } from "../lib/explanation-evaluation.mts";
import { recordPathFeedback, recordFeedback } from "../lib/path-feedback.mts";
import { explanationInstructions, hash } from "../lib/explanation-context.mts";
import { judge, judgeSchema, rubric } from "./judge.mts";
import { generationKey, generationSettings, judgeKey, experimentProvenance } from "./provenance.mts";
import { remoteExampleId } from "./remote.mts";
import { explanationReport, roleReport } from "./report.mts";
import type { EvaluationRow } from "./report.mts";
import type { FrozenExample } from "./data.mts";

export async function readCache(directory: string, key: string): Promise<unknown | null> {
  try { return JSON.parse(await readFile(join(directory, `${key}.json`), "utf8")); }
  catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return null; throw error; }
}
async function writeCache(directory: string, key: string, value: unknown) {
  await mkdir(directory, { recursive: true });
  try { await writeFile(join(directory, `${key}.json`), JSON.stringify(value) + "\n", { flag: "wx" }); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error; }
}
export async function runJudge(example: FrozenExample, candidate: string, client: Client, project: string, cache: string) {
  let replay = false;
  let rootId = "";
  const run = traceable(async (facts: FrozenExample["input"], answer: string) => {
    const cached = await readCache(cache, judgeKey(facts, answer));
    replay = cached !== null;
    const tree = getCurrentRunTree();
    rootId = tree.id;
    tree.metadata = { ...tree.metadata, cache_hit: replay, rubric_hash: hash(rubric) };
    if (replay) {
      tree.metadata.usage_metadata = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
      return judgeSchema.parse(cached);
    }
    const judgment = await judge(facts, answer, client, project);
    await writeCache(cache, judgeKey(facts, answer), judgment);
    return judgment;
  }, { name: "repograph.judge", client, project_name: project, tracingEnabled: true,
    reference_example_id: remoteExampleId(example.id), metadata: { input_hash: example.inputHash } });
  const judgment = await run(example.input, candidate);
  await awaitAllCallbacks(); await client.awaitPendingTraceBatches();
  return { judgment, replay, rootId };
}

export async function runExperiment(options: {
  task: "role" | "explanation"; rows: FrozenExample[]; client: Client; telemetryFailed: () => boolean;
  cache: string; reports: string; datasetId: string; datasetVersion: string; fingerprint: string; prompt?: string;
  name: string; judgeAnswers: boolean; model?: string;
}) {
  const prompt = options.prompt ?? explanationInstructions, project = `repograph-eval-${options.name}-${randomUUID()}`;
  const settings = { ...generationSettings, model: options.model ?? generationSettings.model };
  const provenance = { ...await experimentProvenance(), generationSettings: settings, promptHash: hash(prompt), datasetVersion: options.datasetVersion, fingerprint: options.fingerprint };
  const session = z.object({ id: z.uuid(), name: z.string() }).parse(await options.client.createProject({ projectName: project,
    referenceDatasetId: options.datasetId, metadata: provenance }));
  if (session.name !== project) throw new Error("Experiment project mismatch.");
  const rows: EvaluationRow[] = [];
  await mkdir(options.reports, { recursive: true });
  const filename = join(options.reports, `${project}.json`);
  let interrupted = false;
  const stop = () => { interrupted = true; };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  const report = () => options.task === "role" ? roleReport(options.rows, rows) : explanationReport(options.rows, rows);
  const persist = async () => writeFile(filename, JSON.stringify({ project, provenance, report: report(), rows,
    interrupted, plannedIdentities: options.rows.map((row) => row.id) }, null, 2) + "\n");
  try {
    await persist();
    for (const example of options.rows) {
      if (interrupted) break;
      const row: EvaluationRow = { id: example.id, providerCompleted: false, replay: false };
      let rootId = "";
      const run = traceable(async (input: FrozenExample["input"]) => {
        const tree = getCurrentRunTree(); rootId = tree.id;
        const key = generationKey(options.task, input, prompt, settings.model);
        const cached = await readCache(options.cache, key);
        row.replay = cached !== null;
        tree.metadata = { ...tree.metadata, cache_hit: row.replay };
        if (row.replay) {
          tree.metadata.usage_metadata = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
          row.value = validateExplanation(cached, input.classify); row.providerCompleted = true;
        } else {
          row.value = await generateExplanation(input, { client: options.client, project, prompt, model: settings.model, onResponse: () => { row.providerCompleted = true; } });
          await writeCache(options.cache, key, row.value);
        }
        row.path = evaluateProse(row.value.explanation, example.evidence);
        tree.metadata = { ...tree.metadata, path_evidence: example.evidence, path_evaluation: row.path, replay: row.replay };
        return row.value;
      }, { name: `repograph.eval.${options.task}`, client: options.client, project_name: project, tracingEnabled: true,
        reference_example_id: remoteExampleId(example.id), metadata: { ...provenance, example_id: example.id, input_hash: example.inputHash } });
      try { await run(example.input); }
      catch (error) {
        row.error = error instanceof Error ? error.message : "Generation failed.";
        // An account-wide daily quota cannot succeed for later examples in this run.
        if (/free-models-per-day|openrouter_free_tier_daily/.test(row.error)) interrupted = true;
      }
      await awaitAllCallbacks().catch(() => { row.error = [row.error, "Callback delivery failed"].filter(Boolean).join("; "); });
      try { await options.client.awaitPendingTraceBatches(); }
      catch { row.error = [row.error, "Trace delivery failed"].filter(Boolean).join("; "); }
      if (row.path) row.recording = await recordPathFeedback(rootId, project, row.path, { enabled: !options.telemetryFailed() });
      if (options.task === "role" && row.providerCompleted) row.roleRecording = await recordFeedback(rootId, project, {
        key: "role_agreement", score: row.value?.role === example.reference.role ? 1 : 0, evaluator: "exact-role-v1",
        comment: row.value?.role ?? "invalid_output",
      }, { enabled: !options.telemetryFailed() });
      if (row.value && options.judgeAnswers && !interrupted) {
        try {
          const result = await runJudge(example, row.value.explanation, options.client, project, options.cache);
          row.judgment = result.judgment; row.judgeReplay = result.replay;
          row.usefulnessRecording = await recordFeedback(rootId, project, { key: "usefulness", score: Number(result.judgment.specific_enough),
            evaluator: hash(rubric), comment: result.judgment.reason, sourceRunId: result.rootId, sourceType: "model" },
          { enabled: !options.telemetryFailed() });
          if (options.telemetryFailed()) row.judgeError = "Judge trace delivery unconfirmed.";
        } catch (error) { row.judgeError = error instanceof Error ? error.message : "Evaluator failed."; }
      }
      rows.push(row); await persist();
      console.log(JSON.stringify({ project, identity: row.id, completed: rows.length, planned: options.rows.length,
        providerCompleted: row.providerCompleted, valid: Boolean(row.value), recording: row.recording, replay: row.replay }));
    }
    const result = report();
    console.log(JSON.stringify({ project, filename, ...result }));
    if (interrupted || options.telemetryFailed() || result.status !== "complete") process.exitCode = 1;
    return { project, rows, report: result, interrupted };
  } finally {
    process.off("SIGINT", stop); process.off("SIGTERM", stop);
    await persist();
  }
}
