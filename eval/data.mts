import { z } from "zod";
import { validateParseResult } from "../parser/data.mts";
import { explanationContext, hash, sourceSummary } from "../lib/explanation-context.mts";
import { generatorInput } from "../lib/explanation-generation.mts";
import type { GeneratorInput } from "../lib/explanation-generation.mts";
import { semanticRoleSchema, explanationTargetSchema } from "../lib/explanation-data.mts";
import { pathEvidence } from "../lib/explanation-evaluation.mts";

export const PREPARATION_VERSION = "frozen-context-v1";
export const eligibleRoles = ["component", "hook", "service", "model"] as const;
export type EligibleRole = typeof eligibleRoles[number];
export const eligible = (role: string): role is EligibleRole => eligibleRoles.some((value) => value === role) && semanticRoleSchema.safeParse(role).success;
const digest = z.string().regex(/^[a-f\d]{64}$/);
const relativePath = z.string().min(1).refine((value) => !value.includes("\\") && !value.startsWith("/") &&
  !value.includes(":") && value.split("/").every((part) => part && part !== "." && part !== ".."));
const identitySchema = z.object({
  target: explanationTargetSchema, members: z.array(relativePath),
  files: z.array(z.object({ path: relativePath, hash: digest, role: z.string().nullable() }).strict()),
  edges: z.array(z.object({ source: relativePath, target: relativePath, kind: z.enum(["import", "re-export", "dynamic-import"]) }).strict()),
  classify: z.boolean(),
}).strict();
export const inputSchema = identitySchema.extend({ sources: z.array(z.object({ path: relativePath, exports: z.array(z.string()),
  firstLines: z.string(), source: z.string().optional() }).strict()) }).strict();
export const evidenceSchema = z.object({ allowed: z.array(z.string()), external: z.array(z.string()), routes: z.array(z.string()) }).strict();
export const exampleSchema = z.object({
  id: digest, repository: z.string().url(), commit: z.string().regex(/^[a-f\d]{40}$/), adapter: z.string(),
  preparationVersion: z.literal(PREPARATION_VERSION), inputHash: digest, task: z.enum(["role", "explanation"]),
  input: inputSchema, evidence: evidenceSchema, reference: z.object({ role: z.enum(eligibleRoles).optional() }).strict(), tags: z.array(z.string()),
  attribution: z.string().min(1),
}).strict();
export type FrozenExample = z.infer<typeof exampleSchema>;
export const snapshotSchema = z.object({ repository: z.string().url(), commit: z.string().regex(/^[a-f\d]{40}$/),
  attribution: z.string(), result: z.unknown(), sources: z.array(z.object({ path: relativePath, base64: z.string(), hash: digest }).strict()) }).strict();
export type Snapshot = z.infer<typeof snapshotSchema>;
export function validateSnapshot(value: unknown): Snapshot {
  const snapshot = snapshotSchema.parse(value), result = validateParseResult(snapshot.result);
  if (result.root !== "." || new Set(snapshot.sources.map((source) => source.path)).size !== result.files.length ||
    snapshot.sources.length !== result.files.length) throw new Error("Snapshot source inventory mismatch.");
  for (const file of result.files) {
    const source = snapshot.sources.find((source) => source.path === file.path);
    if (!source || source.hash !== file.contentHash || hash(Buffer.from(source.base64, "base64")) !== file.contentHash) throw new Error(`Snapshot source hash mismatch: ${file.path}`);
  }
  return snapshot;
}
export const manifestSchema = z.object({ version: z.literal(1), preparationVersion: z.literal(PREPARATION_VERSION),
  fingerprint: digest, repositories: z.array(z.object({ repository: z.string(), commit: z.string() }).strict()),
  roles: z.array(exampleSchema), explanations: z.array(exampleSchema),
}).strict();
export type Manifest = z.infer<typeof manifestSchema>;
const summariesBySnapshot = new WeakMap<Snapshot, Map<string, ReturnType<typeof sourceSummary>>>();

export function hideRole(input: GeneratorInput): GeneratorInput {
  if (input.target.kind !== "file") throw new Error("Role holdout must be a file.");
  const path = input.target.path;
  return { ...input, classify: true, files: input.files.map((file) => file.path === path ? { ...file, role: null } : { ...file }) };
}
export function exampleFrom(snapshot: Snapshot, target: z.infer<typeof explanationTargetSchema>, task: "role" | "explanation", tags: string[]): FrozenExample {
  const result = validateParseResult(snapshot.result);
  const context = explanationContext(result, target);
  const summaries = context.files.map((file) => {
    const stored = snapshot.sources.find((source) => source.path === file.path);
    if (!stored || stored.hash !== file.contentHash) throw new Error(`Missing verified source: ${file.path}`);
    const bytes = Buffer.from(stored.base64, "base64");
    if (hash(bytes) !== stored.hash) throw new Error(`Source hash mismatch: ${file.path}`);
    let cache = summariesBySnapshot.get(snapshot);
    if (!cache) { cache = new Map(); summariesBySnapshot.set(snapshot, cache); }
    let full = cache.get(file.path);
    if (!full) { full = sourceSummary(file, bytes.toString("utf8"), true); cache.set(file.path, full); }
    if (context.members.some((member) => member.path === file.path)) return full;
    return { path: full.path, exports: full.exports, firstLines: full.firstLines };
  });
  const normal = generatorInput(context, summaries);
  const input = task === "role" ? hideRole(normal) : normal;
  const role = target.kind === "file" ? result.roles.find((entry) => entry.file === target.path)?.role : undefined;
  if (task === "role" && (!role || !eligible(role))) throw new Error("Ineligible role holdout.");
  const reference = task === "role" && role && eligible(role) ? { role } : {};
  const inputHash = hash(JSON.stringify(input));
  return exampleSchema.parse({ id: hash(JSON.stringify([snapshot.repository, snapshot.commit, task, target])), repository: snapshot.repository,
    commit: snapshot.commit, adapter: result.adapter, preparationVersion: PREPARATION_VERSION, inputHash, task, input,
    evidence: pathEvidence(result, context), reference, tags, attribution: snapshot.attribution });
}
export function fingerprint(rows: FrozenExample[]) {
  return hash(JSON.stringify(rows.map((row) => [row.id, JSON.stringify(row.input)])));
}
export const requiredTags = ["isolated", "outgoing_only", "incoming_only", "both", "colliding_basenames", "aliases_reexports", "commonjs", "outside_folder_importers"];
export function validateManifest(value: unknown): Manifest {
  const manifest = manifestSchema.parse(value);
  const rows = [...manifest.roles, ...manifest.explanations];
  if (new Set(manifest.repositories.map((repository) => repository.repository)).size !== manifest.repositories.length ||
    rows.some((row) => !manifest.repositories.some((repository) => repository.repository === row.repository && repository.commit === row.commit))) {
    throw new Error("Manifest repository provenance is incomplete or duplicated.");
  }
  if (manifest.fingerprint !== fingerprint(rows) || new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("Manifest fingerprint/identities mismatch.");
  for (const row of rows) if (row.inputHash !== hash(JSON.stringify(row.input))) throw new Error(`Input hash mismatch: ${row.id}`);
  const counts = Object.fromEntries(eligibleRoles.map((role) => [role, manifest.roles.filter((row) => row.reference.role === role).length]));
  if (manifest.roles.length !== 32 || Object.values(counts).some((count) => count !== 8) || manifest.explanations.length !== 24 ||
    manifest.explanations.filter((row) => row.input.target.kind === "file").length !== 12 ||
    manifest.explanations.filter((row) => row.input.target.kind === "module").length !== 12 ||
    new Set(rows.map((row) => row.repository)).size < 2 || requiredTags.some((tag) => !manifest.explanations.some((row) => row.tags.includes(tag)))) {
    throw new Error(`Pilot not ready: ${JSON.stringify({ roles: counts, explanations: manifest.explanations.length, missingTags: requiredTags.filter((tag) => !manifest.explanations.some((row) => row.tags.includes(tag))) })}`);
  }
  for (const row of manifest.roles) {
    if (row.task !== "role" || row.input.target.kind !== "file" || !row.input.classify ||
      row.input.files.find((file) => row.input.target.kind === "file" && file.path === row.input.target.path)?.role !== null) throw new Error("Role label leaked into model input.");
  }
  if (manifest.explanations.some((row) => row.task !== "explanation")) throw new Error("Wrong explanation task.");
  return manifest;
}
