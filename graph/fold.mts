import type { Edge, ParsedFile } from "../parser/types.mts";

export interface FoldedModule {
  id: string;
  files: readonly ParsedFile[];
  fanIn: number;
  fanOut: number;
}

export interface FoldedGraph {
  modules: readonly FoldedModule[];
  moduleByFile: ReadonlyMap<string, string>;
  threshold: number;
}

export const comparePaths = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const parentOf = (path: string): string => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
const depthOf = (path: string): number => path === "." ? 0 : path.split("/").length;

function foldAtThreshold(files: readonly ParsedFile[], threshold: number): Map<string, ParsedFile[]> {
  const directories = new Map<string, ParsedFile[]>([[".", []]]);
  for (const file of files) {
    // The adapter's module is a directory. Include empty ancestors so depth is
    // discovered from the repository rather than chosen by the canvas.
    let path = file.module;
    while (!directories.has(path)) {
      directories.set(path, []);
      if (path === ".") break;
      path = parentOf(path);
    }
    directories.get(file.module)?.push(file);
  }
  const deepest = Math.max(0, ...[...directories.keys()].map(depthOf));
  for (let depth = deepest; depth > 0; depth--) {
    // Decide the entire depth from one snapshot, then apply its merges.
    const merges = [...directories]
      .filter(([path, members]) => depthOf(path) === depth && members.length < threshold)
      .sort(([a], [b]) => comparePaths(a, b));
    for (const [path, members] of merges) {
      const parent = directories.get(parentOf(path));
      if (!parent) throw new Error(`Missing parent directory for ${path}`);
      parent.push(...members);
      directories.delete(path);
    }
  }
  return new Map([...directories].filter(([, members]) => members.length > 0));
}

export function foldModules(files: readonly ParsedFile[], edges: readonly Edge[]): FoldedGraph {
  const paths = new Set(files.map((file) => file.path));
  if (paths.size !== files.length) throw new Error("Duplicate parsed file path");
  for (const edge of edges) {
    if (!paths.has(edge.source) || !paths.has(edge.target)) throw new Error("Edge has a missing parsed endpoint");
  }
  let threshold = 2;
  let groups = foldAtThreshold(files, threshold);
  while (groups.size > 24) groups = foldAtThreshold(files, ++threshold);

  const moduleByFile = new Map<string, string>();
  for (const [id, members] of groups) for (const file of members) moduleByFile.set(file.path, id);
  const incoming = new Map([...groups.keys()].map((id) => [id, new Set<string>()]));
  const outgoing = new Map([...groups.keys()].map((id) => [id, new Set<string>()]));
  for (const edge of edges) {
    const source = moduleByFile.get(edge.source);
    const target = moduleByFile.get(edge.target);
    if (source !== target && source !== undefined && target !== undefined) {
      // Count actual outside files, not import occurrences or their kinds.
      incoming.get(target)?.add(edge.source);
      outgoing.get(source)?.add(edge.target);
    }
  }
  const modules = [...groups].sort(([a], [b]) => comparePaths(a, b)).map(([id, members]) => ({
    id,
    files: [...members].sort((a, b) => comparePaths(a.path, b.path)),
    fanIn: incoming.get(id)?.size ?? 0,
    fanOut: outgoing.get(id)?.size ?? 0,
  }));
  return { modules, moduleByFile, threshold };
}

/** Resolve collisions together, retaining only as much leading path as needed. */
export function shortestLabels(paths: readonly string[]): ReadonlyMap<string, string> {
  const parts = new Map([...new Set(paths)].map((path) => [path, path.split("/")]));
  const lengths = new Map([...parts.keys()].map((path) => [path, 1]));
  for (;;) {
    const byLabel = new Map<string, string[]>();
    for (const [path, segments] of parts) {
      const label = segments.slice(-(lengths.get(path) ?? 1)).join("/");
      byLabel.set(label, [...(byLabel.get(label) ?? []), path]);
    }
    let changed = false;
    for (const collisions of byLabel.values()) {
      if (collisions.length < 2) continue;
      for (const path of collisions) {
        const length = lengths.get(path) ?? 1;
        if (length < (parts.get(path)?.length ?? 0)) {
          lengths.set(path, length + 1);
          changed = true;
        }
      }
    }
    if (!changed) return new Map([...byLabel].flatMap(([label, members]) => members.map((path) => [path, label])));
  }
}
