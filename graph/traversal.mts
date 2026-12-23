import type { Edge, ParsedFile } from "../parser/types.mts";

export type WalkDirection = "incoming" | "outgoing";

export function indexGraph(files: readonly ParsedFile[], edges: readonly Edge[]) {
  const incoming = new Map(files.map((file) => [file.path, new Set<string>()]));
  const outgoing = new Map(files.map((file) => [file.path, new Set<string>()]));
  for (const edge of edges) {
    const source = outgoing.get(edge.source);
    const target = incoming.get(edge.target);
    if (!source || !target) throw new Error(`Graph edge has a missing endpoint: ${edge.source} → ${edge.target}`);
    source.add(edge.target);
    target.add(edge.source);
  }
  return { incoming, outgoing };
}

export type GraphIndex = ReturnType<typeof indexGraph>;

/** Breadth first so a file reached by several paths retains its shortest distance. */
export function walkGraph(graph: GraphIndex, start: string, direction: WalkDirection, depth = 2) {
  if (!Number.isSafeInteger(depth) || depth < 0) throw new Error("Walk depth must be a nonnegative integer");
  const neighbours = graph[direction];
  if (!neighbours.has(start)) throw new Error(`Unknown walk start: ${start}`);
  const seen = new Set([start]);
  const queue = [{ path: start, depth: 0 }];
  const results: { path: string; depth: number }[] = [];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const entry = queue[cursor];
    if (entry.depth >= depth) continue;
    for (const path of neighbours.get(entry.path) ?? []) {
      if (seen.has(path)) continue;
      seen.add(path);
      const next = { path, depth: entry.depth + 1 };
      queue.push(next);
      results.push(next);
    }
  }
  return results.sort((a, b) => a.depth - b.depth || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Each DFS back edge supplies a real closed walk, without enumerating exponentially many cycles. */
export function importCycles(graph: GraphIndex): readonly (readonly string[])[] {
  const neighbours = new Map([...graph.outgoing].map(([path, targets]) => [path, [...targets].sort()]));
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const stack: { path: string; next: number }[] = [];
  const cycles: string[][] = [];
  for (const start of [...neighbours.keys()].sort()) {
    if (visited.has(start)) continue;
    visited.add(start);
    active.set(start, 0);
    stack.push({ path: start, next: 0 });
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const targets = neighbours.get(frame.path);
      const target = targets?.[frame.next++];
      if (target === undefined) {
        active.delete(frame.path);
        stack.pop();
        continue;
      }
      const beginning = active.get(target);
      if (beginning !== undefined) cycles.push([...stack.slice(beginning).map((entry) => entry.path), target]);
      else if (!visited.has(target)) {
        visited.add(target);
        active.set(target, stack.length);
        stack.push({ path: target, next: 0 });
      }
    }
  }
  return cycles;
}
