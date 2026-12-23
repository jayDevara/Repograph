import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { requireCredentials, repositoryRoot } from "../scripts/environment.mts";
import { hash } from "../lib/explanation-context.mts";
import { validateManifest, validateSnapshot, exampleFrom } from "./data.mts";
import type { Manifest } from "./data.mts";
import { evaluationClient, publishDataset, materialize } from "./remote.mts";
import { currentPrompt, previousPrompt, generationKey } from "./provenance.mts";
import { loadAnchors, calibrate } from "./calibration.mts";
import { runExperiment } from "./run.mts";
import { pairedReport } from "./report.mts";
import { inspectTraffic } from "./traffic.mts";

export async function resolveManifestPath(filename?: string, directory = resolve(repositoryRoot, "eval/data")): Promise<string> {
  if (filename !== undefined) return resolve(filename);
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    throw new Error(`No prepared manifest in ${directory}. Run pnpm eval:prepare first, or pass a manifest filename.`);
  }
  const manifests = entries.filter((entry) => entry.isFile() && /^manifest-[a-f\d]{64}\.json$/.test(entry.name))
    .map((entry) => join(directory, entry.name)).sort();
  if (!manifests.length) throw new Error(`No prepared manifest in ${directory}. Run pnpm eval:prepare first, or pass a manifest filename.`);
  // Multiple frozen datasets need an explicit choice to preserve reproducibility.
  if (manifests.length > 1) throw new Error(`Multiple prepared manifests in ${directory}. Pass one explicitly, for example pnpm eval:roles "${manifests[0]}". Available manifests: ${manifests.join(", ")}`);
  return manifests[0];
}

export async function loadManifest(filename: string): Promise<Manifest> {
  const manifest = validateManifest(JSON.parse(await readFile(filename, "utf8")));
  for (const repository of manifest.repositories) {
    const snapshot = validateSnapshot(JSON.parse(await readFile(join(dirname(filename), "snapshots",
      `${new URL(repository.repository).pathname.slice(1).replaceAll("/", "--")}.json`), "utf8")));
    if (snapshot.repository !== repository.repository || snapshot.commit !== repository.commit) throw new Error("Snapshot provenance mismatch.");
    for (const row of [...manifest.roles, ...manifest.explanations].filter((row) => row.repository === repository.repository)) {
      const prepared = exampleFrom(snapshot, row.input.target, row.task, row.tags);
      if (JSON.stringify(prepared) !== JSON.stringify(row)) throw new Error(`Frozen context parity failed: ${row.id}`);
    }
  }
  return manifest;
}
async function budget(manifest: Manifest, version: string, cache: string, prompts: string[], mode: string, anchors: number) {
  const tasks = mode === "calibrate" ? [] : mode === "roles" ? manifest.roles.map((row) => ({ row, prompt: prompts[0] }))
    : manifest.explanations.flatMap((row) => prompts.map((prompt) => ({ row, prompt })));
  const replays: string[] = [];
  for (const { row, prompt } of tasks) {
    try { await stat(join(cache, `${generationKey(row.task, row.input, prompt)}.json`)); replays.push(row.id); }
    catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  }
  const judgeCalls = mode === "compare" ? manifest.explanations.length * prompts.length : 0;
  console.log(JSON.stringify({ manifestHash: hash(JSON.stringify(manifest)), fingerprint: manifest.fingerprint, datasetVersion: version,
    counts: { roles: manifest.roles.length, explanations: manifest.explanations.length, anchors },
    distribution: Object.fromEntries(["component", "hook", "service", "model"].map((role) => [role, manifest.roles.filter((row) => row.reference.role === role).length])),
    promptHashes: prompts.map(hash), plannedGenerationCacheReplays: replays, plannedJudgeCacheReplays: "Determined inside each judge trace after candidate bytes are available",
    maximumRemainingModelCalls: tasks.length - replays.length + judgeCalls + anchors, pilotMaximumCalls: 134,
    concurrency: 1, automaticRetries: 0 }));
}
export async function dispatch(command: string | undefined, args: string[]) {
  if (command === "traffic") {
    if (args.length) throw new Error("Usage: eval traffic");
    requireCredentials(false);
    const transport = evaluationClient();
    const report = await inspectTraffic(transport.client);
    const directory = resolve(repositoryRoot, "eval/reports"); await mkdir(directory, { recursive: true });
    const filename = join(directory, `traffic-${Date.now()}.json`);
    await writeFile(filename, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    console.log(JSON.stringify({ filename, ...report }));
    if (transport.failed()) process.exitCode = 1;
    return;
  }
  if (!command || !["publish", "roles", "roles-candidate", "roles-prepare", "calibrate", "compare"].includes(command) || args.length > 1 || args.some((arg) => arg.startsWith("--"))) {
    throw new Error("Usage: node scripts/eval.mts prepare [directory] | publish|roles|roles-candidate|roles-prepare|calibrate|compare [manifest.json] | traffic");
  }
  const filename = await resolveManifestPath(args[0]);
  console.log(JSON.stringify({ manifest: filename }));
  const manifest = await loadManifest(filename), prompt = await currentPrompt();
  if (command === "roles-candidate" || command === "roles-prepare") {
    const { runRoleTrial } = await import("./role-trial.mts");
    await runRoleTrial(manifest, filename, prompt, command === "roles-prepare");
    return;
  }
  const cache = resolve(repositoryRoot, ".cache/evals"), reports = resolve(repositoryRoot, "eval/reports");
  // Both gates precede any comparison model call, credential check or remote mutation.
  let previous: Awaited<ReturnType<typeof previousPrompt>> | undefined;
  let anchors: Awaited<ReturnType<typeof loadAnchors>> | undefined;
  if (command === "compare" || command === "calibrate") {
    const failures: string[] = [];
    if (command === "compare") try { previous = await previousPrompt(); } catch (error) { failures.push(error instanceof Error ? error.message : "Missing historical prompt"); }
    try { anchors = await loadAnchors(join(dirname(filename), "anchors.json"), manifest.explanations); }
    catch (error) { failures.push(error instanceof Error ? error.message : "Missing reviewed anchors"); }
    if (failures.length) throw new Error(failures.join("; "));
  }
  requireCredentials(command !== "publish");
  const transport = evaluationClient(), client = transport.client;
  if (command === "publish") {
    const completed = [];
    const checkpoints: { task: string; datasetId: string; completed: string[]; missing: string[] }[] = [];
    await mkdir(reports, { recursive: true });
    const publicationReport = join(reports, `publication-${manifest.fingerprint}-${Date.now()}.json`);
    async function checkpoint(value: typeof checkpoints[number]) {
      const index = checkpoints.findIndex((row) => row.task === value.task);
      if (index === -1) checkpoints.push(value); else checkpoints[index] = value;
      await writeFile(publicationReport, JSON.stringify({ status: "partial", manifest: manifest.fingerprint, checkpoints }, null, 2) + "\n");
    }
    try {
      completed.push(await publishDataset(client, "roles", manifest.roles, checkpoint));
      completed.push(await publishDataset(client, "explanations", manifest.explanations, checkpoint));
    } finally {
      await mkdir(reports, { recursive: true });
      await writeFile(publicationReport, JSON.stringify({
        status: completed.length === 2 ? "complete" : "partial", manifest: manifest.fingerprint, completed, checkpoints,
        missing: ["roles", "explanations"].slice(completed.length),
      }, null, 2) + "\n");
    }
    console.log(JSON.stringify({ status: "published", datasets: completed, maximumPilotCalls: 134 })); return;
  }
  const dataset = await materialize(client, command === "roles" ? "roles" : "explanations", command === "roles" ? manifest.roles : manifest.explanations);
  await budget(manifest, dataset.version, cache, command === "compare" && previous ? [prompt, previous.text] : [prompt], command, anchors?.length ?? 0);
  if (command === "roles") {
    await runExperiment({ task: "role", rows: dataset.rows, client, telemetryFailed: transport.failed, cache, reports,
      datasetId: dataset.datasetId, datasetVersion: dataset.version, fingerprint: dataset.fingerprint, name: "roles", judgeAnswers: false }); return;
  }
  if (!anchors) throw new Error("not_ready: reviewed anchors unavailable.");
  if (!await calibrate(anchors, dataset.rows, client, transport.failed, cache, reports)) throw new Error("Judge uncalibrated: human review required before comparison.");
  if (command === "calibrate") return;
  if (!previous) throw new Error("not_ready: historical prompt unavailable.");
  const shared = { task: "explanation" as const, rows: dataset.rows, client, telemetryFailed: transport.failed, cache, reports,
    datasetId: dataset.datasetId, datasetVersion: dataset.version, fingerprint: dataset.fingerprint, judgeAnswers: true };
  const current = await runExperiment({ ...shared, name: "current", prompt });
  const retired = current.interrupted ? { project: null, rows: [] } : await runExperiment({ ...shared, name: "previous", prompt: previous.text });
  const paired = pairedReport(dataset.rows, current.rows, retired.rows);
  await writeFile(join(reports, `paired-${current.project}-${retired.project}.json`), JSON.stringify({
    currentProject: current.project, previousProject: retired.project, provenance: previous.provenance, ...paired,
  }, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(paired));
  if (paired.status !== "complete") process.exitCode = 1;
}
