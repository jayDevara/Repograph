import type { Edge, ParsedFile } from "../parser/types.mts";
import { possibleEntryPoint } from "../adapters/insight-entry-points.mts";
import { importCycles, indexGraph } from "./traversal.mts";

export const insightSentences = {
  unimported: "No parsed file imports this file.",
  cycles: "These resolved imports form a cycle.",
  importers: "An unusual number of parsed files import this file.",
  long: "This file has more than 500 lines.",
} as const;

function quartile(sorted: readonly number[], fraction: number): number {
  if (!sorted.length) return 0;
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
}

export function repositoryInsights(files: readonly ParsedFile[], edges: readonly Edge[]) {
  const graph = indexGraph(files, edges);
  const counts = files.map((file) => graph.incoming.get(file.path)?.size ?? 0).sort((a, b) => a - b);
  const q1 = quartile(counts, .25);
  const q3 = quartile(counts, .75);
  const importerFence = q3 + 1.5 * (q3 - q1);
  const byPath = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {
    graph,
    unimported: byPath.filter((file) => graph.incoming.get(file.path)?.size === 0 && !possibleEntryPoint(file.path)),
    cycles: importCycles(graph),
    importers: byPath.filter((file) => {
      const count = graph.incoming.get(file.path)?.size ?? 0;
      return count >= 5 && count > importerFence;
    }).sort((a, b) => (graph.incoming.get(b.path)?.size ?? 0) - (graph.incoming.get(a.path)?.size ?? 0) || (a.path < b.path ? -1 : 1)),
    long: byPath.filter((file) => file.lineCount > 500).sort((a, b) => b.lineCount - a.lineCount || (a.path < b.path ? -1 : 1)),
    importerFence,
  };
}
