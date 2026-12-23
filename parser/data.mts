import { readFile, writeFile } from "node:fs/promises";
import { calculateCoverage } from "./coverage.mts";
import { calculateFanCounts, deduplicateEdges } from "./graph.mts";
import { categoriesFor } from "../adapters/taxonomy.mts";
import type { Coverage, Edge, ImportCounts, ImportKind, ImportOutcome, ParsedFile, ParseResult, SkippedFile, SkipReason } from "./types.mts";

const kinds: readonly ImportKind[] = ["import", "re-export", "dynamic-import"];
const skipReasons: readonly SkipReason[] = ["excluded-directory", "unsupported-extension", "symbolic-link", "read-error", "syntax-error"];
const statuses = ["total", "resolved", "external", "excluded", "unresolved"] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function path(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !value.includes("\\") &&
    !value.startsWith("/") && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function kind(value: unknown): value is ImportKind {
  return value === "import" || value === "re-export" || value === "dynamic-import";
}

function skipReason(value: unknown): value is SkipReason {
  return value === "excluded-directory" || value === "unsupported-extension" || value === "symbolic-link" || value === "read-error" || value === "syntax-error";
}

function file(value: unknown): value is ParsedFile {
  return record(value) && path(value.path) && (value.module === "." || path(value.module)) &&
    (value.language === "typescript" || value.language === "javascript") && count(value.lineCount) &&
    typeof value.contentHash === "string" && /^[a-f0-9]{64}$/.test(value.contentHash) && count(value.fanIn) && count(value.fanOut) &&
    (value.commonJsExports === undefined || (Array.isArray(value.commonJsExports) &&
      value.commonJsExports.every((name: unknown) => typeof name === "string") && new Set(value.commonJsExports).size === value.commonJsExports.length));
}

function edge(value: unknown): value is Edge {
  return record(value) && path(value.source) && path(value.target) && kind(value.kind);
}

function skippedFile(value: unknown): value is SkippedFile {
  return record(value) && path(value.path) && skipReason(value.reason) && typeof value.detail === "string" && value.detail.length > 0;
}

function outcome(value: unknown): value is ImportOutcome {
  if (!record(value) || !path(value.source) || !kind(value.kind) ||
    !(value.specifier === null || typeof value.specifier === "string") ||
    !count(value.line) || value.line === 0 || !count(value.column) || value.column === 0 || typeof value.typeOnly !== "boolean" ||
    !(value.resolutionMode === null || value.resolutionMode === "import" || value.resolutionMode === "require")) return false;
  if (value.status === "resolved") return path(value.target);
  if (typeof value.detail !== "string" || value.detail.length === 0) return false;
  if (value.status === "excluded") return path(value.target) && skipReason(value.reason);
  if (value.status === "external") return (value.target === null || typeof value.target === "string") &&
    (value.reason === "node-builtin" || value.reason === "url" || value.reason === "package-dependency" || value.reason === "outside-repository");
  return value.status === "unresolved" && (
    value.reason === "module-not-found" || value.reason === "non-literal-dynamic-import" || value.reason === "non-literal-require" ||
    value.reason === "unsupported-import-equals" || value.reason === "invalid-specifier" ||
    value.reason === "configuration-error" || value.reason === "target-unreadable"
  );
}

function counts(value: unknown): value is ImportCounts {
  return record(value) && statuses.every((status) => count(value[status]));
}

function coverage(value: unknown): value is Coverage {
  if (!record(value) || !record(value.files) || !record(value.byKind)) return false;
  const reasons = value.files.byReason;
  const byKind = value.byKind;
  return count(value.files.found) && count(value.files.parsed) && count(value.files.skipped) &&
    record(reasons) && skipReasons.every((reason) => count(reasons[reason])) && count(value.modules) &&
    counts(value.imports) && kinds.every((kind) => counts(byKind[kind]));
}

function result(value: unknown): value is ParseResult {
  return record(value) && value.schemaVersion === 1 && typeof value.root === "string" && value.root.length > 0 &&
    typeof value.adapter === "string" && value.adapter.length > 0 &&
    Array.isArray(value.roles) && value.roles.every((item: unknown) => record(item) && path(item.file) && typeof item.role === "string") &&
    Array.isArray(value.routes) && value.routes.every((item: unknown) => record(item) && path(item.file) &&
      typeof item.method === "string" && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ALL)$/.test(item.method) && typeof item.path === "string" && item.path.startsWith("/")) &&
    Array.isArray(value.files) && value.files.every(file) && Array.isArray(value.edges) && value.edges.every(edge) &&
    Array.isArray(value.imports) && value.imports.every(outcome) &&
    Array.isArray(value.skippedFiles) && value.skippedFiles.every(skippedFile) &&
    Array.isArray(value.configurationDiagnostics) && value.configurationDiagnostics.every((item: unknown) =>
      record(item) && typeof item.path === "string" && typeof item.detail === "string") && coverage(value.coverage);
}

function sameCounts(left: ImportCounts, right: ImportCounts): boolean {
  return statuses.every((status) => left[status] === right[status]);
}

export class UnsupportedParseResultError extends Error {}

/** Validate both the wire shape and the graph/accounting invariants at the boundary. */
export function validateParseResult(value: unknown): ParseResult {
  // Retired extraction snapshots must not silently become complete maps.
  if (record(value)) {
    const omitted = record(value.coverage) && record(value.coverage.files) && record(value.coverage.files.byReason)
      ? value.coverage.files.byReason["analysis-limit"] : undefined;
    if (Object.hasOwn(value, "selection") || (typeof omitted === "number" && omitted > 0) ||
      (Array.isArray(value.skippedFiles) && value.skippedFiles.some((file: unknown) => record(file) && file.reason === "analysis-limit"))) {
      throw new UnsupportedParseResultError("This saved result used a removed extraction mode. Rerun the analysis to generate a supported map.");
    }
  }
  // Older snapshots only used the generic adapter. Preserve them without inventing framework roles.
  if (record(value) && value.adapter === "generic" && value.roles === undefined && value.routes === undefined && Array.isArray(value.files) && value.files.every(file)) {
    value = { ...value, roles: value.files.map((file) => ({ file: file.path, role: file.language })), routes: [] };
  }
  if (!result(value)) throw new Error("Invalid parser data: expected ParseResult schemaVersion 1.");
  const paths = new Set(value.files.map((file) => file.path));
  const allowedRoles = new Set(categoriesFor(value.adapter).map((category) => category.id));
  if (value.roles.length !== paths.size || new Set(value.roles.map((entry) => entry.file)).size !== paths.size ||
    value.roles.some((entry) => !paths.has(entry.file) || !allowedRoles.has(entry.role))) {
    throw new Error("Invalid parser roles: expected one known role per parsed file.");
  }
  if (value.routes.some((route) => !paths.has(route.file)) ||
    new Set(value.routes.map((route) => JSON.stringify([route.file, route.method, route.path]))).size !== value.routes.length) {
    throw new Error("Invalid parser routes: unknown source or duplicate route.");
  }
  const skipped = new Map(value.skippedFiles.map((file) => [file.path, file]));
  if (paths.size !== value.files.length || skipped.size !== value.skippedFiles.length || [...skipped.keys()].some((path) => paths.has(path))) {
    throw new Error("Invalid parser data: file paths must be unique across parsed and skipped files.");
  }
  const expectedEdges: Edge[] = [];
  for (const entry of value.imports) {
    if (!paths.has(entry.source)) throw new Error(`Invalid import source: ${entry.source}`);
    if (entry.status === "resolved") {
      if (!paths.has(entry.target)) throw new Error(`Invalid import target: ${entry.target}`);
      expectedEdges.push({ source: entry.source, target: entry.target, kind: entry.kind });
    } else if (entry.status === "excluded") {
      if (skipped.get(entry.target)?.reason !== entry.reason) throw new Error(`Excluded import has no matching skipped file: ${entry.target}`);
    }
  }
  const edges = deduplicateEdges(value.edges);
  const expected = deduplicateEdges(expectedEdges);
  if (edges.length !== value.edges.length || edges.length !== expected.length || edges.some((edge, index) => {
    const other = expected[index];
    return !other || edge.source !== other.source || edge.target !== other.target || edge.kind !== other.kind;
  })) throw new Error("Invalid parser data: edges must match resolved imports without duplicates.");
  const fans = calculateFanCounts([...paths], value.edges);
  for (const file of value.files) {
    const fan = fans.get(file.path);
    if (!fan || file.fanIn !== fan.fanIn || file.fanOut !== fan.fanOut) throw new Error(`Invalid fan counts: ${file.path}`);
  }
  const expectedCoverage = calculateCoverage(value.files, value.skippedFiles, value.imports);
  const actual = value.coverage;
  if (actual.files.found !== expectedCoverage.files.found || actual.files.parsed !== expectedCoverage.files.parsed ||
    actual.files.skipped !== expectedCoverage.files.skipped || actual.modules !== expectedCoverage.modules ||
    skipReasons.some((reason) => actual.files.byReason[reason] !== expectedCoverage.files.byReason[reason]) ||
    !sameCounts(actual.imports, expectedCoverage.imports) || kinds.some((kind) => !sameCounts(actual.byKind[kind], expectedCoverage.byKind[kind]))) {
    throw new Error("Invalid parser data: coverage does not match files and import outcomes.");
  }
  return value;
}

export async function writeParseResult(outputPath: string, result: ParseResult): Promise<void> {
  validateParseResult(result);
  await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}

export async function readParseResult(inputPath: string): Promise<ParseResult> {
  const value: unknown = JSON.parse(await readFile(inputPath, "utf8"));
  return validateParseResult(value);
}
