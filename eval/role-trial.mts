import { constants } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { validateParseResult } from "../parser/data.mts";
import { hash } from "../lib/explanation-context.mts";
import { requireCredentials, repositoryRoot } from "../scripts/environment.mts";
import { acquireSnapshots, corpus } from "./prepare.mts";
import { eligible, eligibleRoles, exampleFrom, fingerprint, validateManifest } from "./data.mts";
import type { FrozenExample, Manifest, Snapshot } from "./data.mts";
import { evaluationClient, materialize, publishDataset } from "./remote.mts";
import { generationKey } from "./provenance.mts";
import { readCache, runExperiment } from "./run.mts";
import type { EvaluationRow } from "./report.mts";
import { z } from "zod";

const additionalCorpus = ["jaredpalmer/formik", "danielfsousa/express-rest-boilerplate", "meanjs/mean",
  "madhums/node-express-mongoose-demo", "w3tecch/express-typescript-boilerplate", "sequelize/express-example", "sahat/hackathon-starter",
  "lujakob/nestjs-realworld-example-app"];
const HOLDOUT_REVISION = "role-holdout-v2";
const retiredHoldoutFile = resolve(repositoryRoot, "eval/role-trial-data/manifest-6c4243b9a462f9fdadc43fe655a0146415682e252984ca82e8cb9797f5405a02.json");
export const ROLE_BASELINE_MODEL = "nvidia/nemotron-3.5-lightning-20260807:free";
export const ROLE_CANDIDATE_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free";

export function targetContents(rows: FrozenExample[]): Set<string> {
  return new Set(rows.flatMap((row) => row.input.files.filter((file) => row.input.members.includes(file.path)).map((file) => file.hash)));
}

export function selectRoleHoldout(snapshots: Snapshot[], development: FrozenExample[], retired: FrozenExample[] = []): FrozenExample[] {
  const used = targetContents([...development, ...retired]);
  const candidates = snapshots.flatMap((snapshot) => {
    const parsed = validateParseResult(snapshot.result);
    return parsed.files.flatMap((file) => {
      const role = parsed.roles.find((entry) => entry.file === file.path)?.role;
      return role && eligible(role) ? [{ snapshot, file, role,
        order: hash(JSON.stringify([HOLDOUT_REVISION, snapshot.repository, snapshot.commit, file.path])) }] : [];
    });
  }).sort((a, b) => a.order.localeCompare(b.order));
  const selected: typeof candidates = [];
  for (const candidate of candidates) {
    if (used.has(candidate.file.contentHash) || selected.filter((entry) => entry.role === candidate.role).length >= 8) continue;
    selected.push(candidate); used.add(candidate.file.contentHash);
  }
  const counts = Object.fromEntries(eligibleRoles.map((role) => [role, selected.filter((entry) => entry.role === role).length]));
  if (selected.length !== 32 || Object.values(counts).some((count) => count !== 8)) {
    throw new Error(`Role holdout coverage unavailable: ${JSON.stringify(counts)}. No model call was made.`);
  }
  return selected.map(({ snapshot, file }) => exampleFrom(snapshot, { kind: "file", path: file.path }, "role", [HOLDOUT_REVISION]));
}

export function roleTargetReached(planned: FrozenExample[], rows: EvaluationRow[]): boolean {
  return planned.length === 32 && rows.length === 32 && new Set(rows.map((row) => row.id)).size === 32 &&
    planned.every((example) => rows.some((row) => row.id === example.id && row.providerCompleted && row.value)) &&
    rows.filter((row) => row.value?.role === planned.find((example) => example.id === row.id)?.reference.role).length >= 30;
}

function pathOutcomes(rows: EvaluationRow[]) {
  return Object.fromEntries(["pass", "fail", "ambiguous", "checker_error", "invalid_output"].map((status) =>
    [status, rows.filter((row) => row.path?.status === status).length]));
}

async function archive(filename: string, text: string) {
  try { await writeFile(filename, text, { flag: "wx" }); }
  catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST") || await readFile(filename, "utf8") !== text) throw error;
  }
}

export async function reserveRoleHoldout(filename: string, identity: { candidatePromptHash: string; candidateModel: string; holdoutFingerprint: string }) {
  try {
    const previous = z.object({ candidatePromptHash: z.string(), candidateModel: z.string(), holdoutFingerprint: z.string() })
      .parse(JSON.parse(await readFile(filename, "utf8")));
    if (previous.candidatePromptHash !== identity.candidatePromptHash || previous.candidateModel !== identity.candidateModel || previous.holdoutFingerprint !== identity.holdoutFingerprint) {
      throw new Error("This holdout was already evaluated with another policy or model. Freeze new data before testing a changed candidate; do not tune on holdout answers.");
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    await archive(filename, JSON.stringify(identity, null, 2) + "\n");
  }
}

export async function runRoleTrial(manifest: Manifest, manifestFile: string, baselinePrompt: string, prepareOnly = false) {
  const reports = resolve(repositoryRoot, "eval/reports"), directory = resolve(repositoryRoot, "eval/role-trial-v2-data");
  const cache = resolve(repositoryRoot, ".cache/evals"), prompts = resolve(repositoryRoot, "eval/prompts");
  const policy = await readFile(join(prompts, "role-policy.txt"), "utf8"), candidatePrompt = baselinePrompt + policy;
  const retired = validateManifest(JSON.parse(await readFile(retiredHoldoutFile, "utf8")));
  await mkdir(join(directory, "snapshots"), { recursive: true });
  for (const { data, input } of [{ data: manifest, input: manifestFile }, { data: retired, input: retiredHoldoutFile }]) for (const repository of data.repositories) {
    const name = `${new URL(repository.repository).pathname.slice(1).replaceAll("/", "--")}.json`;
    try { await copyFile(join(dirname(input), "snapshots", name), join(directory, "snapshots", name), constants.COPYFILE_EXCL); }
    catch (error) { if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error; }
  }
  const snapshots = await acquireSnapshots(directory, [...corpus, ...additionalCorpus]);
  const roles = selectRoleHoldout(snapshots, manifest.roles, retired.roles);
  const holdout = validateManifest({ ...manifest, roles, repositories: snapshots.map(({ repository, commit }) => ({ repository, commit })),
    fingerprint: fingerprint([...roles, ...manifest.explanations]) });
  const holdoutFile = join(directory, `manifest-${holdout.fingerprint}.json`);
  await archive(holdoutFile, JSON.stringify(holdout, null, 2) + "\n");
  await archive(join(prompts, `role-baseline-${hash(baselinePrompt)}.txt`), baselinePrompt);
  await archive(join(prompts, `role-candidate-${hash(candidatePrompt)}.txt`), candidatePrompt);
  await mkdir(reports, { recursive: true });
  const filename = join(reports, `role-trial-${Date.now()}.json`);
  const developmentContext = new Set([...manifest.roles, ...retired.roles].flatMap((row) => row.input.files.map((file) => file.hash)));
  const provenance = { baselinePromptHash: hash(baselinePrompt), candidatePromptHash: hash(candidatePrompt),
    baselineModel: ROLE_BASELINE_MODEL, candidateModel: ROLE_CANDIDATE_MODEL,
    developmentManifest: manifestFile, holdoutManifest: holdoutFile,
    holdoutRevision: HOLDOUT_REVISION, retiredHoldoutManifest: retiredHoldoutFile,
    excludedPriorTargetContents: targetContents([...manifest.roles, ...retired.roles]).size,
    developmentFingerprint: fingerprint(manifest.roles), holdoutFingerprint: fingerprint(roles),
    target: 0.93, requiredMatchesPerSet: 30, examplesPerSet: 32,
    heldoutTargetsPreviouslySeenAsNeighbours: roles.filter((row) => [...targetContents([row])].some((value) => developmentContext.has(value))).length,
    interpretation: "Convention-labelled file holdout. Previously inspected development errors informed the policy; no claim of independently reviewed semantic accuracy or repository-level generalization." };
  await archive(filename, JSON.stringify({ status: "prepared", ...provenance }, null, 2) + "\n");
  console.log(JSON.stringify({ status: "prepared", filename, ...provenance }));
  if (prepareOnly) return { filename, ...provenance };
  requireCredentials(true);
  const transport = evaluationClient(), client = transport.client;
  const development = await materialize(client, "roles", manifest.roles);
  await publishDataset(client, "roles-holdout", roles);
  const validation = await materialize(client, "roles-holdout", roles);
  let maximumNewModelCalls = 0;
  for (const { examples, prompt, model } of [
    { examples: manifest.roles, prompt: baselinePrompt, model: ROLE_BASELINE_MODEL },
    { examples: manifest.roles, prompt: candidatePrompt, model: ROLE_CANDIDATE_MODEL },
    { examples: roles, prompt: candidatePrompt, model: ROLE_CANDIDATE_MODEL },
  ]) for (const row of examples) if (await readCache(cache, generationKey("role", row.input, prompt, model)) === null) maximumNewModelCalls++;
  const links = { development: await client.getDatasetUrl({ datasetId: development.datasetId }),
    holdout: await client.getDatasetUrl({ datasetId: validation.datasetId }) };
  console.log(JSON.stringify({ maximumNewModelCalls, automaticRetries: 0, concurrency: 1, links }));
  const common = { task: "role" as const, client, telemetryFailed: transport.failed, cache, reports, judgeAnswers: false };
  const baseline = await runExperiment({ ...common, rows: development.rows, datasetId: development.datasetId, datasetVersion: development.version,
    fingerprint: development.fingerprint, prompt: baselinePrompt, model: ROLE_BASELINE_MODEL, name: "roles-baseline" });
  const candidate = await runExperiment({ ...common, rows: development.rows, datasetId: development.datasetId, datasetVersion: development.version,
    fingerprint: development.fingerprint, prompt: candidatePrompt, model: ROLE_CANDIDATE_MODEL, name: `roles-candidate-ultra-${hash(candidatePrompt).slice(0, 8)}` });
  const developmentPassed = roleTargetReached(development.rows, candidate.rows);
  if (developmentPassed) {
    await reserveRoleHoldout(join(directory, `holdout-consumed-${fingerprint(roles)}.json`), {
      candidatePromptHash: hash(candidatePrompt), candidateModel: ROLE_CANDIDATE_MODEL, holdoutFingerprint: fingerprint(roles),
    });
  }
  const heldout = developmentPassed ? await runExperiment({ ...common, rows: validation.rows, datasetId: validation.datasetId,
    datasetVersion: validation.version, fingerprint: validation.fingerprint, prompt: candidatePrompt,
    model: ROLE_CANDIDATE_MODEL, name: `roles-holdout-ultra-${hash(candidatePrompt).slice(0, 8)}` }) : undefined;
  const targetMet = developmentPassed && Boolean(heldout && roleTargetReached(validation.rows, heldout.rows));
  const pathNonRegression = candidate.rows.filter((row) => row.path?.status === "fail").length <= baseline.rows.filter((row) => row.path?.status === "fail").length;
  const mismatches = (planned: FrozenExample[], rows: EvaluationRow[]) => planned.flatMap((example) => {
    const row = rows.find((row) => row.id === example.id);
    return row?.value?.role === example.reference.role ? [] : [{ id: example.id, repository: example.repository,
      target: example.input.target, expected: example.reference.role, actual: row?.value?.role ?? null, error: row?.error ?? null }];
  });
  const summary = { status: targetMet ? "role_target_met" : "role_target_not_met", ...provenance, links, maximumNewModelCalls,
    targetMet, pathNonRegression, productionChanged: false,
    recordingComplete: [baseline, candidate, ...(heldout ? [heldout] : [])].every((run) => run.report.status === "complete") && !transport.failed(),
    baseline: { project: baseline.project, report: baseline.report, paths: pathOutcomes(baseline.rows) },
    development: { project: candidate.project, report: candidate.report, paths: pathOutcomes(candidate.rows), mismatches: mismatches(development.rows, candidate.rows) },
    holdout: heldout ? { project: heldout.project, report: heldout.report, paths: pathOutcomes(heldout.rows), mismatches: mismatches(validation.rows, heldout.rows) } : null };
  await writeFile(filename, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify({ filename, ...summary }));
  if (!targetMet || !pathNonRegression || !summary.recordingComplete) process.exitCode = 1;
}
