import type { Edge, ParsedFile } from "../parser/types.mts";
import { comparePaths } from "./fold.mts";

export interface FileDetails {
  file: ParsedFile;
  dependencies: readonly ParsedFile[];
  dependents: readonly ParsedFile[];
}

/** Lists and counts share the same distinct, resolved neighbours. */
export function repositoryDetails(files: readonly ParsedFile[], edges: readonly Edge[]) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const neighbours = new Map(files.map((file) => [file.path, { incoming: new Set<string>(), outgoing: new Set<string>() }]));
  for (const edge of edges) {
    const source = neighbours.get(edge.source);
    const target = neighbours.get(edge.target);
    if (!source || !target) throw new Error(`Detail edge has a missing endpoint: ${edge.source} → ${edge.target}`);
    source.outgoing.add(edge.target);
    target.incoming.add(edge.source);
  }
  function members(paths: ReadonlySet<string>): ParsedFile[] {
    return [...paths].sort(comparePaths).map((path) => {
      const file = byPath.get(path);
      if (!file) throw new Error(`Missing detail file: ${path}`);
      return file;
    });
  }
  const byFile = new Map<string, FileDetails>(files.map((file) => {
    const adjacent = neighbours.get(file.path);
    if (!adjacent) throw new Error(`Missing neighbours: ${file.path}`);
    return [file.path, { file, dependencies: members(adjacent.outgoing), dependents: members(adjacent.incoming) }];
  }));
  const details = [...byFile.values()];
  return {
    byFile,
    mostDependedOn: details.filter((entry) => entry.dependents.length > 0)
      .sort((a, b) => b.dependents.length - a.dependents.length || comparePaths(a.file.path, b.file.path)),
    // With no importers, outgoing neighbours give a useful reading order, not an unused-code verdict.
    readingStarts: details.filter((entry) => entry.dependents.length === 0)
      .sort((a, b) => b.dependencies.length - a.dependencies.length || comparePaths(a.file.path, b.file.path)),
  };
}

export function fileKinds(files: readonly ParsedFile[]) {
  return [
    { label: "TypeScript", count: files.filter((file) => file.language === "typescript").length },
    { label: "JavaScript", count: files.filter((file) => file.language === "javascript").length },
  ].filter((kind) => kind.count > 0);
}
