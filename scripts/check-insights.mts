import assert from "node:assert/strict";
import type { Edge, ParsedFile } from "../parser/types.mts";
import { indexGraph, importCycles, walkGraph } from "../graph/traversal.mts";
import { repositoryInsights } from "../graph/insights.mts";
import { possibleEntryPoint } from "../adapters/insight-entry-points.mts";
import { foldModules } from "../graph/fold.mts";
import { parseMapCheckRepository } from "./helpers/map-repository.mts";

function file(path: string, lineCount = 10): ParsedFile {
  return { path, module: path.slice(0, path.lastIndexOf("/")) || ".", language: "typescript", lineCount, contentHash: "0".repeat(64), fanIn: 0, fanOut: 0 };
}
function edge(source: string, target: string): Edge { return { source, target, kind: "import" }; }

const files = ["a", "b", "c", "d", "e", "isolated"].map((path) => file(path));
const edges = [edge("a", "b"), edge("a", "c"), edge("b", "c"), edge("c", "d"), edge("d", "a"), edge("e", "a"), edge("a", "a")];
const graph = indexGraph(files, [...edges, { ...edges[0], kind: "re-export" }]);
assert.deepEqual(walkGraph(graph, "a", "outgoing"), [{ path: "b", depth: 1 }, { path: "c", depth: 1 }, { path: "d", depth: 2 }]);
assert.deepEqual(walkGraph(graph, "a", "incoming"), [{ path: "d", depth: 1 }, { path: "e", depth: 1 }, { path: "c", depth: 2 }]);
assert.deepEqual(walkGraph(graph, "a", "incoming", 3).at(-1), { path: "b", depth: 3 });
assert.equal(walkGraph(graph, "a", "outgoing", 1).length, 2);
assert.equal(walkGraph(graph, "a", "outgoing", 0).length, 0);
assert.equal(walkGraph(graph, "isolated", "incoming").length, 0);
assert.throws(() => walkGraph(graph, "absent", "incoming"), /Unknown/);
assert.throws(() => walkGraph(graph, "a", "incoming", -1), /depth/);
assert.throws(() => indexGraph(files, [edge("absent", "a")]), /missing endpoint/);
assert.deepEqual(importCycles(graph), [["a", "a"], ["a", "b", "c", "d", "a"]]);
assert.deepEqual(importCycles(indexGraph(files, [edge("a", "b"), edge("b", "c"), edge("a", "c")])), []);

const entries = ["app/page.tsx", "src/app/api/test/route.ts", "apps/web/app/(group)/layout.tsx", "src/app/loading.tsx", "app/sitemap.ts", "pages/index.tsx", "examples/demo/pages/api/test.js", "src/middleware.ts", "proxy.ts", "next.config.mjs", "eslint.config.mjs", "config/database.ts"];
for (const path of entries) assert(possibleEntryPoint(path), `Must suppress possible framework entry: ${path}`);
const insightFiles = [file("lib/standalone.ts"), file("lib/long.ts", 501), file("lib/boundary.ts", 500), ...entries.map((path) => file(path))];
const insights = repositoryInsights(insightFiles, []);
assert.deepEqual(insights.unimported.map((entry) => entry.path), ["lib/boundary.ts", "lib/long.ts", "lib/standalone.ts"]);
assert.deepEqual(insights.long.map((entry) => entry.path), ["lib/long.ts"]);
assert.equal(insights.importers.length, 0);
const hubFiles = [file("hub"), ...Array.from({ length: 20 }, (_, index) => file(`source-${index}`))];
assert.deepEqual(repositoryInsights(hubFiles, hubFiles.slice(1).map((entry) => edge(entry.path, "hub"))).importers.map((entry) => entry.path), ["hub"]);
assert.equal(repositoryInsights(hubFiles, hubFiles.slice(1, 5).map((entry) => edge(entry.path, "hub"))).importers.length, 0, "Four importers do not reach the floor");

const deepFiles = Array.from({ length: 25000 }, (_, index) => file(String(index).padStart(5, "0")));
const deepEdges = deepFiles.slice(1).map((entry, index) => edge(deepFiles[index].path, entry.path));
const deepGraph = indexGraph(deepFiles, deepEdges);
assert.equal(importCycles(deepGraph).length, 0);
deepEdges.push(edge(deepFiles[deepFiles.length - 1].path, deepFiles[0].path));
const deepCycles = importCycles(indexGraph(deepFiles, deepEdges));
assert.equal(deepCycles.length, 1);
assert.equal(deepCycles[0].length, 25001);

const parsed = await parseMapCheckRepository();
const before = JSON.stringify(parsed);
const actual = repositoryInsights(parsed.files, parsed.edges);
assert(actual.cycles.length > 0, "Freshly parsed imports must expose the source repository's cycles");
assert(actual.importers.some((file) => file.path === "core/hub.ts"));
assert(actual.long.some((file) => file.path === "core/long.ts"));
for (const cycle of actual.cycles) {
  assert.equal(cycle[0], cycle.at(-1));
  for (let index = 1; index < cycle.length; index++) assert(actual.graph.outgoing.get(cycle[index - 1])?.has(cycle[index]), `Invented cycle step: ${cycle[index - 1]} → ${cycle[index]}`);
}
const reversed = repositoryInsights([...parsed.files].reverse(), [...parsed.edges].reverse());
assert.deepEqual(actual.cycles, reversed.cycles);
for (const entry of parsed.files) {
  for (const direction of ["incoming", "outgoing"] as const) {
    const first = actual.graph[direction].get(entry.path) ?? new Set<string>();
    const second = [...first].flatMap((path) => [...(actual.graph[direction].get(path) ?? [])]);
    const expected = new Set([...first, ...second]);
    expected.delete(entry.path);
    assert.deepEqual(new Set(walkGraph(actual.graph, entry.path, direction).map((result) => result.path)), expected);
  }
}
const folded = foldModules(parsed.files, parsed.edges);
for (const language of ["typescript", "javascript"] as const) {
  const matching = new Set(parsed.files.filter((entry) => entry.language === language).map((entry) => entry.path));
  assert(matching.size > 0, `Exercise the ${language} category with parsed source files.`);
  assert.equal(folded.modules.reduce((total, folder) => total + folder.files.filter((entry) => matching.has(entry.path)).length, 0), matching.size);
}
assert.equal(JSON.stringify(parsed), before);
console.log("Walks: both directions, shortest distance, depth limits, duplicate imports, cycles and isolated files pass.");
console.log("Cycle detection: 25,000-file chain and closed cycle pass without recursion.");
console.log(`Parsed repository insights: ${actual.unimported.length} files nothing imports; ${actual.importers.length} many-importer files; ${actual.cycles.length} closed cycle paths; ${actual.long.length} long files.`);
console.log(`Real cycle: ${actual.cycles[0].join(" → ")}`);
console.log("Framework entry suppression, thresholds, category count conservation and unchanged parser data pass. Browser acceptance remains manual.");
