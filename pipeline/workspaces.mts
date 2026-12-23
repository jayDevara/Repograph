import { hostname, tmpdir } from "node:os";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { isAnalysisId, isWorkingStage } from "../lib/analysis-progress.mts";
import type { WorkingStage } from "../lib/analysis-progress.mts";

export interface RunIdentity { organizationId: string; analysisId: string; runId: string }
interface Owner extends RunIdentity { schemaVersion: 1; pid: number; host: string; stage: WorkingStage; released: boolean }
const workspaceRoot = join(tmpdir(), "repograph-runs");

async function safeRoot(path: string): Promise<string> {
  await mkdir(path, { recursive: true });
  if ((await lstat(path)).isSymbolicLink()) throw new Error("Refusing a symbolic-link workspace root.");
  return realpath(path);
}

async function removeWorkspace(root: string, directory: string): Promise<void> {
  const target = resolve(directory);
  if (dirname(target) !== root || !/^run-[A-Za-z0-9]+$/.test(target.slice(root.length + 1))) {
    throw new Error("Refusing cleanup outside the owned workspace root.");
  }
  try {
    if ((await lstat(target)).isSymbolicLink() || await realpath(target) !== target) throw new Error("Refusing a redirected workspace path.");
    await rm(target, { recursive: true, force: true });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) throw error;
  }
}

function owner(value: unknown): value is Owner {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return "schemaVersion" in value && value.schemaVersion === 1 && "pid" in value && typeof value.pid === "number" && Number.isSafeInteger(value.pid) && value.pid > 0 &&
    "host" in value && value.host === hostname() && "organizationId" in value && typeof value.organizationId === "string" && /^org_[A-Za-z0-9]+$/.test(value.organizationId) &&
    "analysisId" in value && typeof value.analysisId === "string" && isAnalysisId(value.analysisId) &&
    "runId" in value && typeof value.runId === "string" && isAnalysisId(value.runId) && "stage" in value && isWorkingStage(value.stage) &&
    "released" in value && typeof value.released === "boolean";
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    // Permission errors and reused PIDs are treated conservatively as alive.
    return !(error && typeof error === "object" && "code" in error && error.code === "ESRCH");
  }
}

export async function createRunWorkspace(identity?: RunIdentity, rootPath = workspaceRoot) {
  const root = await safeRoot(rootPath);
  const directory = await mkdtemp(join(root, "run-"));
  const marker = identity ? { ...identity, schemaVersion: 1, pid: process.pid, host: hostname(), stage: "fetching" as WorkingStage, released: false } : null;
  async function save() {
    if (!marker) return;
    const next = join(directory, "owner.next");
    await writeFile(next, JSON.stringify(marker), { flag: "w" });
    await rename(next, join(directory, "owner.json"));
  }
  async function setStage(stage: WorkingStage) {
    if (!marker) return;
    if (marker.released) throw new Error("A released workspace cannot resume processing.");
    marker.stage = stage;
    await save();
  }
  async function release() { if (marker) { marker.released = true; await save(); } }
  try { await save(); }
  catch (error) { await removeWorkspace(root, directory); throw error; }
  return { directory, setStage, release, remove: () => removeWorkspace(root, directory) };
}

/** No age cutoff: require a dead owner or an owner's explicit terminal release. */
export async function recoverRunWorkspaces(
  organizationId: string,
  finalize: (identity: RunIdentity, stage: WorkingStage) => Promise<unknown>,
  apply: boolean,
  rootPath = workspaceRoot,
) {
  const root = await safeRoot(rootPath);
  const recovered: { directory: string; runId: string; removed: boolean }[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^run-[A-Za-z0-9]+$/.test(entry.name)) continue;
    const directory = join(root, entry.name);
    const marker = join(directory, "owner.json");
    let value: unknown;
    try {
      const info = await lstat(marker);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) throw new Error("Invalid owner marker.");
      value = JSON.parse(await readFile(marker, "utf8"));
    } catch (error) {
      console.warn(`Workspace ownership could not be verified; retained ${directory}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (!owner(value) || value.organizationId !== organizationId || (!value.released && alive(value.pid))) continue;
    if (apply) {
      // If DB finalization fails, retain the marker and files for another attempt.
      await finalize(value, value.stage);
      await removeWorkspace(root, directory);
    }
    recovered.push({ directory, runId: value.runId, removed: apply });
    if (recovered.length === 50) break;
  }
  return recovered;
}
