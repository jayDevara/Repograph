import type { ParseResult } from "../parser/types.mts";
import type { ExplanationContext } from "./explanation-context.mts";
import { checkPaths, PATH_EVALUATOR_VERSION } from "./path-checker.mts";
import type { PathEvidence, PathResult } from "./path-checker.mts";

export function pathEvidence(result: ParseResult, context: ExplanationContext): PathEvidence {
  const paths = new Set(context.files.map((file) => file.path));
  return { allowed: [...paths, ...(context.target.kind === "module" ? [context.target.id] : [])],
    external: [...new Set(result.imports.flatMap((entry) => paths.has(entry.source) && entry.status === "external" &&
      entry.specifier !== null ? [entry.specifier] : []))],
    routes: [...new Set(result.routes.filter((route) => paths.has(route.file)).map((route) => route.path))] };
}
export function evaluateProse(text: string, evidence: PathEvidence): PathResult {
  try { return checkPaths(text, evidence); }
  catch (error) {
    console.error("Path evaluation unavailable:", error instanceof Error ? error.message : "checker failed");
    return { version: PATH_EVALUATOR_VERSION, status: "checker_error", score: null, spans: [], violations: [],
      occurrences: 0, ambiguous: 0, zeroReferences: false };
  }
}
