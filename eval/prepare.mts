import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";
import { tmpdir } from "node:os";
import { githubRepository, fetchArchive, selectArchive } from "../pipeline/github.mts";
import { parseRepository } from "../parser/index.mts";
import { validateParseResult } from "../parser/data.mts";
import { calculateCoverage } from "../parser/coverage.mts";
import { foldModules } from "../graph/fold.mts";
import { explanationContext, hash } from "../lib/explanation-context.mts";
import { eligible, eligibleRoles, exampleFrom, fingerprint, PREPARATION_VERSION, requiredTags, snapshotSchema, validateSnapshot, validateManifest } from "./data.mts";
import type { Snapshot, FrozenExample } from "./data.mts";

// Selection is deterministic and frozen before any provider prediction.
export const corpus = ["streamich/react-use", "hagopj13/node-express-boilerplate", "gothinkster/node-express-realworld-example-app", "santiq/bulletproof-nodejs"];

export async function acquireSnapshots(output: string, repositories: readonly string[] = corpus): Promise<Snapshot[]> {
  const directory = join(output, "snapshots");
  await mkdir(directory, { recursive: true });
  const snapshots: Snapshot[] = [];
  for (const name of repositories) {
    const filename = join(directory, `${name.replaceAll("/", "--")}.json`);
    let existing: string | undefined;
    try { existing = await readFile(filename, "utf8"); } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
    if (existing) { snapshots.push(validateSnapshot(JSON.parse(existing))); continue; }
    const temporaryDirectory = await realpath(tmpdir());
    const workspace = await mkdtemp(join(temporaryDirectory, "repograph-eval-"));
    try {
      const repository = githubRepository(`https://github.com/${name}`);
      const archive = await fetchArchive(repository, workspace);
      const selected = await selectArchive(archive.archivePath, workspace);
      const parsed = await parseRepository(selected.directory);
      const skippedFiles = [...parsed.skippedFiles, ...selected.skippedFiles];
      // Diagnostics can mention the local acquisition root; never retain that root.
      const sanitized: unknown = JSON.parse(JSON.stringify({ ...parsed, root: ".", skippedFiles,
        coverage: calculateCoverage(parsed.files, skippedFiles, parsed.imports) }).replaceAll(JSON.stringify(parsed.root).slice(1, -1), "<repository>"));
      const result = validateParseResult(sanitized);
      const sources = [];
      for (const file of result.files) {
        const bytes = await readFile(join(selected.directory, file.path));
        if (hash(bytes) !== file.contentHash) throw new Error(`Source changed during acquisition: ${file.path}`);
        sources.push({ path: file.path, base64: bytes.toString("base64"), hash: file.contentHash });
      }
      let license = "License text unavailable; consult the immutable repository source.";
      for (const path of ["LICENSE", "LICENSE.md", "LICENSE.txt"]) {
        try { license = await readFile(join(selected.directory, path), "utf8"); break; } catch { /* No alternative attribution is invented. */ }
      }
      const snapshot = snapshotSchema.parse({ repository: repository.url, commit: archive.commitSha,
        result, sources, attribution: `${repository.url}/tree/${archive.commitSha}\n\n${license}` });
      await writeFile(filename, JSON.stringify(snapshot) + "\n", { flag: "wx" });
      snapshots.push(snapshot);
      console.log(JSON.stringify({ repository: repository.url, commit: archive.commitSha, adapter: result.adapter,
        files: result.files.length, skipped: result.skippedFiles.length }));
    } finally {
      if (dirname(workspace) !== temporaryDirectory) throw new Error("Refusing cleanup outside temporary directory.");
      await rm(workspace, { recursive: true, force: true });
    }
  }
  return snapshots;
}

function tagsFor(snapshot: Snapshot, target: FrozenExample["input"]["target"]): string[] {
  const result = validateParseResult(snapshot.result);
  const context = explanationContext(result, target), members = new Set(context.identity.members);
  const outgoing = context.edges.some((edge) => members.has(edge.source) && !members.has(edge.target));
  const incoming = context.edges.some((edge) => members.has(edge.target) && !members.has(edge.source));
  const tags = [outgoing ? incoming ? "both" : "outgoing_only" : incoming ? "incoming_only" : "isolated"];
  if (new Set(context.files.map((file) => basename(file.path))).size < context.files.length) tags.push("colliding_basenames");
  const imports = result.imports.filter((entry) => members.has(entry.source));
  if (imports.some((entry) => entry.status === "resolved" && (entry.kind === "re-export" ||
    (entry.specifier && !entry.specifier.startsWith(".") && !entry.specifier.startsWith("/"))))) tags.push("aliases_reexports");
  if (imports.some((entry) => entry.resolutionMode === "require")) tags.push("commonjs");
  if (target.kind === "module" && incoming) tags.push("outside_folder_importers");
  return tags;
}

export function selectPilot(snapshots: Snapshot[]) {
  const roles: FrozenExample[] = [], explanations: FrozenExample[] = [];
  const usedSources = new Set<string>();
  const candidates: { snapshot: Snapshot; target: FrozenExample["input"]["target"]; tags: string[]; content: string }[] = [];
  for (const snapshot of snapshots) {
    const result = validateParseResult(snapshot.result);
    for (const file of result.files) {
      const role = result.roles.find((entry) => entry.file === file.path)?.role;
      if (role && eligible(role) && roles.filter((row) => row.reference.role === role).length < 8 && !usedSources.has(file.contentHash)) {
        roles.push(exampleFrom(snapshot, { kind: "file", path: file.path }, "role", [])); usedSources.add(file.contentHash);
      }
    }
    for (const file of result.files) {
      const target = { kind: "file", path: file.path } as const;
      candidates.push({ snapshot, target, tags: tagsFor(snapshot, target), content: file.contentHash });
    }
    for (const folder of foldModules(result.files, result.edges).modules) {
      const target = { kind: "module", id: folder.id } as const;
      candidates.push({ snapshot, target, tags: tagsFor(snapshot, target), content: hash(JSON.stringify(folder.files.map((file) => file.contentHash).sort())) });
    }
  }
  const covered = new Set<string>(), explanationSources = new Set<string>();
  while (explanations.length < 24) {
    const available = candidates.filter((entry) => !explanationSources.has(entry.content) &&
      explanations.filter((row) => row.input.target.kind === entry.target.kind).length < 12);
    available.sort((a, b) => b.tags.filter((tag) => !covered.has(tag)).length - a.tags.filter((tag) => !covered.has(tag)).length);
    const next = available[0];
    if (!next) break;
    explanations.push(exampleFrom(next.snapshot, next.target, "explanation", next.tags));
    next.tags.forEach((tag) => covered.add(tag)); explanationSources.add(next.content);
  }
  const counts = Object.fromEntries(eligibleRoles.map((role) => [role, roles.filter((row) => row.reference.role === role).length]));
  console.log(JSON.stringify({ roles: counts, explanations: explanations.length, files: explanations.filter((row) => row.input.target.kind === "file").length,
    folders: explanations.filter((row) => row.input.target.kind === "module").length, missingTags: requiredTags.filter((tag) => !covered.has(tag)),
    concentration: Object.fromEntries(eligibleRoles.map((role) => [role, Object.fromEntries(snapshots.map((snapshot) => [snapshot.repository,
      roles.filter((row) => row.repository === snapshot.repository && row.reference.role === role).length]))])) }));
  return validateManifest({ version: 1, preparationVersion: PREPARATION_VERSION, fingerprint: fingerprint([...roles, ...explanations]),
    repositories: snapshots.map(({ repository, commit }) => ({ repository, commit })), roles, explanations });
}
export async function prepare(output: string) {
  const manifest = selectPilot(await acquireSnapshots(output));
  const filename = join(output, `manifest-${manifest.fingerprint}.json`);
  try { await writeFile(filename, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" }); }
  catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST") ||
      validateManifest(JSON.parse(await readFile(filename, "utf8"))).fingerprint !== manifest.fingerprint) throw error;
  }
  console.log(JSON.stringify({ status: "frozen", manifest: filename, fingerprint: manifest.fingerprint, maximumCalls: 134 }));
  return manifest;
}
