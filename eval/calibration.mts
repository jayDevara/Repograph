import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hash } from "../lib/explanation-context.mts";
import { recordFeedback } from "../lib/path-feedback.mts";
import type { Recording } from "../lib/path-feedback.mts";
import { rubric, judgeSchema } from "./judge.mts";
import { runJudge } from "./run.mts";
import type { FrozenExample } from "./data.mts";
import type { Client } from "langsmith";
import { experimentProvenance } from "./provenance.mts";

const anchorSchema = z.object({ exampleId: z.string(), inputHash: z.string(), kind: z.enum(["file", "module"]),
  category: z.enum(["useful", "generic", "unsupported"]), candidate: z.string().trim().min(1), specific_enough: z.boolean(),
  review: z.object({ reviewer: z.string().trim().min(1), reviewedAt: z.string().datetime({ offset: true }),
    independentFacts: z.literal(true), independentLabels: z.literal(true) }).strict(),
}).strict();
export async function loadAnchors(filename: string, rows: FrozenExample[]) {
  let raw: string;
  try { raw = await readFile(filename, "utf8"); }
  catch { throw new Error(`not_ready: six human-reviewed judge anchors missing (${filename}).`); }
  const anchors = z.array(anchorSchema).length(6).parse(JSON.parse(raw));
  if (new Set(anchors.map((anchor) => `${anchor.kind}/${anchor.category}`)).size !== 6) throw new Error("Anchors must cover all three categories for a file and folder.");
  for (const anchor of anchors) {
    const row = rows.find((row) => row.id === anchor.exampleId);
    if (!row || row.inputHash !== anchor.inputHash || row.input.target.kind !== anchor.kind) throw new Error("Anchor facts are not a frozen pilot context.");
    if (anchor.specific_enough !== (anchor.category === "useful")) throw new Error("Anchor category and human label disagree.");
  }
  return anchors;
}
export async function calibrate(anchors: Awaited<ReturnType<typeof loadAnchors>>, rows: FrozenExample[], client: Client,
  telemetryFailed: () => boolean, cache: string, reports: string) {
  const project = `repograph-eval-calibration-${randomUUID()}`;
  await client.createProject({ projectName: project, metadata: { ...await experimentProvenance(), rubricHash: hash(rubric), anchorsHash: hash(JSON.stringify(anchors)),
    limitation: "Six anchors do not establish general judge validity; same-model self preference remains possible." } });
  const decisions: { anchor: z.infer<typeof anchorSchema>; judgment?: z.infer<typeof judgeSchema>; replay?: boolean;
    recording?: Recording; agrees: boolean; error?: string }[] = [];
  await mkdir(reports, { recursive: true });
  const filename = join(reports, `${project}.json`);
  await writeFile(filename, JSON.stringify({ status: "partial", project, rubricHash: hash(rubric), decisions,
    missing: anchors.map((anchor) => `${anchor.kind}/${anchor.category}`) }, null, 2) + "\n", { flag: "wx" });
  for (const anchor of anchors) {
    const example = rows.find((row) => row.id === anchor.exampleId);
    if (!example) throw new Error("Missing anchor context.");
    try {
      const result = await runJudge(example, anchor.candidate, client, project, cache);
      const recording = await recordFeedback(result.rootId, project, { key: "anchor_agreement", evaluator: hash(rubric),
        score: Number(result.judgment.specific_enough === anchor.specific_enough), comment: result.judgment.reason }, { enabled: !telemetryFailed() });
      decisions.push({ anchor, judgment: result.judgment, replay: result.replay, recording,
        agrees: result.judgment.specific_enough === anchor.specific_enough });
    } catch (error) { decisions.push({ anchor, error: error instanceof Error ? error.message : "Judge failed.", agrees: false }); }
    await writeFile(filename, JSON.stringify({ status: "partial", project, rubricHash: hash(rubric), decisions,
      missing: anchors.slice(decisions.length).map((anchor) => `${anchor.kind}/${anchor.category}`) }, null, 2) + "\n");
  }
  const calibrated = decisions.length === 6 && decisions.every((decision) => decision.agrees && "recording" in decision && decision.recording === "confirmed") && !telemetryFailed();
  await writeFile(filename, JSON.stringify({ status: calibrated ? "calibrated" : "uncalibrated", project, rubricHash: hash(rubric), decisions,
    disagreements: decisions.filter((decision) => !decision.agrees), missing: [] }, null, 2) + "\n");
  console.log(JSON.stringify({ status: calibrated ? "calibrated" : "uncalibrated", filename }));
  if (!calibrated) process.exitCode = 1;
  return calibrated;
}
