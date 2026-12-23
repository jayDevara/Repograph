import type { Edge } from "./types.mts";

export function deduplicateEdges(edges: readonly Edge[]): Edge[] {
  const unique = new Map<string, Edge>();
  for (const edge of edges) {
    unique.set(JSON.stringify([edge.source, edge.target, edge.kind]), { ...edge });
  }
  return [...unique.values()].sort(
    (a, b) =>
      a.source.localeCompare(b.source) ||
      a.target.localeCompare(b.target) ||
      a.kind.localeCompare(b.kind),
  );
}

/** Fan counts describe distinct neighbours, even across different import kinds. */
export function calculateFanCounts(filePaths: readonly string[], edges: readonly Edge[]) {
  const neighbours = new Map(
    filePaths.map((path) => [path, { incoming: new Set<string>(), outgoing: new Set<string>() }]),
  );
  for (const edge of edges) {
    const source = neighbours.get(edge.source);
    const target = neighbours.get(edge.target);
    if (!source || !target) throw new Error(`Edge has a missing endpoint: ${edge.source} -> ${edge.target}`);
    source.outgoing.add(edge.target);
    target.incoming.add(edge.source);
  }
  return new Map(
    [...neighbours].map(([path, value]) => [
      path,
      { fanIn: value.incoming.size, fanOut: value.outgoing.size },
    ]),
  );
}
