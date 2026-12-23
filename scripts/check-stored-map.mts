import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { isValidElement, Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import { ts } from "ts-morph";
import { parseRepository } from "../parser/index.mts";
import { decodeStoredAnalysisMap } from "../lib/stored-analysis-data.mts";
import { UnsupportedParseResultError, validateParseResult } from "../parser/data.mts";
import type { StoredAnalysisMap } from "../lib/stored-analysis-data.mts";
import { analysisMapPath, analysisProgressPath, analysisStages } from "../lib/analysis-progress.mts";
import { foldModules } from "../graph/fold.mts";
import { createScene } from "../graph/scene.mts";

const root = await mkdtemp(join(tmpdir(), "repograph-stored-map-"));
try {
  await writeFile(join(root, "source.ts"), "export { value } from './target';\nimport('./missing');\n");
  await writeFile(join(root, "target.ts"), "export const value = 1;\n");
  const result = await parseRepository(root);
  const envelope = { id: "14753e25-ec01-4d3d-ba58-31b8ccd8d978", runId: "24753e25-ec01-4d3d-ba58-31b8ccd8d978", repositoryUrl: "https://github.com/fixture/map",
    status: "completed", stage: "completed", message: "Completed.", commitSha: "a".repeat(40), result };
  const stored = decodeStoredAnalysisMap(envelope);
  assert.ok(stored?.ready);
  assert.equal(stored.commitSha, envelope.commitSha);
  assert.equal(stored.runId, envelope.runId);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, runId: "invalid" }), /metadata/);
  assert.deepEqual(stored.result.files, result.files);
  assert.deepEqual(stored.result.edges, result.edges);
  assert.equal(stored.result.coverage.imports.unresolved, 1);
  const folded = foldModules(stored.result.files, stored.result.edges);
  assert.equal(folded.moduleByFile.size, 2);
  assert.ok(createScene(folded, stored.result.edges, new Set()).modules.length > 0);
  assert.equal(decodeStoredAnalysisMap(null), null);
  const unfinished = decodeStoredAnalysisMap({ ...envelope, stage: "parsing", status: "running", result: null, commitSha: null });
  assert.ok(unfinished && !unfinished.ready);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, commitSha: null }), /commit SHA/);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, repositoryUrl: "javascript:alert(1)" }), /metadata/);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, result: { ...result, files: result.files.slice(0, 1) } }));
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, result: { ...result, edges: [] } }), /edges/);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, result: { ...result, files: result.files.map((file) => ({ ...file, fanIn: 99 })) } }), /fan counts/);
  assert.throws(() => decodeStoredAnalysisMap({ ...envelope, result: null }), /parser data/);
  assert(!Object.hasOwn(result, "selection"));
  assert(!Object.hasOwn(result.coverage.files.byReason, "analysis-limit"));
  // Full snapshots saved during the removed feature's lifetime are still valid.
  const olderFull = { ...result, coverage: { ...result.coverage, files: { ...result.coverage.files,
    byReason: { ...result.coverage.files.byReason, "analysis-limit": 0 } } } };
  assert(decodeStoredAnalysisMap({ ...envelope, result: olderFull })?.ready);
  const retiredResult = { ...olderFull, selection: {
    entryLimit: 50_000, archiveEntries: 50_001, selectedEntries: 4, omittedFiles: 49_998, omittedDirectories: ["large"],
  } };
  assert.throws(() => validateParseResult(retiredResult), UnsupportedParseResultError);
  const retired = decodeStoredAnalysisMap({ ...envelope, result: retiredResult });
  assert(retired && !retired.ready && retired.reason === "unsupported-result");
  assert(!("result" in retired), "An unsupported snapshot cannot expose an incomplete map.");
  const retiredWithoutSummary = { ...olderFull, skippedFiles: [...result.skippedFiles,
    { path: "large/omitted.ts", reason: "analysis-limit", detail: "Historical omission." }] };
  assert.throws(() => validateParseResult(retiredWithoutSummary), UnsupportedParseResultError);
  assert.throws(() => validateParseResult({ ...olderFull, coverage: { ...olderFull.coverage, files: { ...olderFull.coverage.files,
    byReason: { ...olderFull.coverage.files.byReason, "analysis-limit": 1 } } } }), UnsupportedParseResultError);
  // Exercise the real server component without a browser, session or database.
  // Revalidation of an old map URL must follow the current run's stage.
  class NavigationRedirect extends Error {
    readonly path: string;
    constructor(path: string) { super(`Redirect: ${path}`); this.path = path; }
  }
  let currentMap: StoredAnalysisMap | null = stored;
  const routeSource = await readFile(new URL("../app/(workspace)/analyses/[analysisId]/map/page.tsx", import.meta.url), "utf8");
  const compiled = ts.transpileModule(routeSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  const route: unknown = runInNewContext(`${compiled.outputText}\nStoredMap;`, {
    exports: {},
    require(name: string): unknown {
      switch (name) {
        case "react": return { Suspense };
        case "react/jsx-runtime": return jsxRuntime;
        case "next/link": return { __esModule: true, default: () => null };
        case "@clerk/nextjs/server": return { auth: { protect: async () => ({ orgId: "org_navigationcheck", userId: "user_navigationcheck" }) } };
        case "next/navigation": return {
          redirect(path: string) { throw new NavigationRedirect(path); },
          notFound() { throw new Error("Not found"); },
        };
        case "@/lib/stored-analysis": return { readStoredAnalysisMap: async () => currentMap };
        case "@/lib/explanation-store": return { readExplanationRoles: async () => [] };
        case "@/lib/explain.mts": return { tracingStatus: () => "Fixture tracing unavailable" };
        case "@/lib/analysis-progress.mts": return { analysisMapPath, analysisProgressPath };
        case "@/components/map/coverage-banner": return { CoverageBanner: () => null };
        case "@/components/map/repository-map": return { RepositoryMap: () => null };
        case "@/components/rerun-analysis": return { RerunAnalysis: () => jsxRuntime.jsx("button", { children: "Rerun analysis" }) };
        case "@/components/analysis-unavailable": return { AnalysisUnavailable: () => jsxRuntime.jsx("p", { children: "Analysis unavailable" }) };
        default: throw new Error(`Unexpected route dependency: ${name}`);
      }
    },
  });
  assert(typeof route === "function");
  const nextRun = "34753e25-ec01-4d3d-ba58-31b8ccd8d978";
  const render = (run?: string): Promise<unknown> => route({
    params: Promise.resolve({ analysisId: envelope.id }), searchParams: Promise.resolve({ run }),
  });
  for (const stage of analysisStages.filter((stage) => stage !== "completed")) {
    currentMap = decodeStoredAnalysisMap({ ...envelope, runId: nextRun, stage, status: stage === "failed" ? "failed" : "running", result: null, commitSha: null });
    for (const run of [envelope.runId, nextRun, undefined]) {
      await assert.rejects(() => render(run), (error: unknown) => error instanceof NavigationRedirect &&
        error.path === analysisProgressPath(envelope.id, nextRun), `${stage}: old, current and missing run URLs must reach progress, never an unavailable map.`);
    }
  }
  currentMap = { ...stored, runId: nextRun };
  await assert.rejects(() => render(envelope.runId), (error: unknown) => error instanceof NavigationRedirect &&
    error.path === analysisMapPath(envelope.id, nextRun));
  assert(isValidElement(await render(nextRun)), "A completed current run still renders its map.");
  currentMap = { ...retired, runId: nextRun };
  const unsupportedPage = await render(nextRun);
  assert(isValidElement(unsupportedPage), "Unsupported completed snapshots show a rerun page without redirecting back to progress.");
  const unsupportedMarkup = renderToStaticMarkup(unsupportedPage);
  assert.match(unsupportedMarkup, /Analysis needs to be rerun/);
  assert.match(unsupportedMarkup, /Rerun analysis/);
  currentMap = null;
  const removedPage = await render(nextRun);
  assert(isValidElement(removedPage));
  assert.match(renderToStaticMarkup(removedPage), /Analysis unavailable/);
  console.log("Stored map checks passed: parser round-trip, graph folding/layout, unresolved imports, unfinished/missing analyses and corrupt/truncated graph rejection.");
  console.log("Rerun navigation checks passed: old/current/missing run URLs reach live progress until completion, then the completed map.");
  console.log("Retired snapshot checks passed: ordinary historical results still load; truncated historical results require rerun without a redirect loop.");
} finally { await rm(root, { recursive: true, force: true }); }
