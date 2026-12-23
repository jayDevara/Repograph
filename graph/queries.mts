import type { Edge, ParsedFile } from "../parser/types.mts";
import type { EffectiveRole } from "./roles.mts";
import { genericRole } from "./roles.mts";
import { comparePaths } from "./fold.mts";
import { repositoryDetails } from "./details.mts";

export function searchFiles(files: readonly ParsedFile[], query: string, members?: ReadonlySet<string>) {
  return files.filter((file) => (!members || members.has(file.path)) && file.path.includes(query))
    .sort((a, b) => comparePaths(a.path, b.path));
}

export function repositorySummary(files: readonly ParsedFile[], edges: readonly Edge[], conventionRoles: readonly { file: string; role: string }[]) {
  const roles = new Map(conventionRoles.map((entry) => [entry.file, entry.role]));
  const details = repositoryDetails(files, edges);
  return {
    files: files.length, edges: new Set(edges.map((edge) => JSON.stringify(edge))).size,
    conventionalUnidentified: files.filter((file) => genericRole(roles.get(file.path))).length,
    mostDependedOn: details.mostDependedOn.slice(0, 5).map((entry) => ({ path: entry.file.path, count: entry.dependents.length })),
    readingStarts: details.readingStarts.slice(0, 5).map((entry) => ({ path: entry.file.path, count: entry.dependencies.length })),
  };
}

export function effectiveRoleCounts(roles: readonly EffectiveRole[]) {
  const counts = new Map<string, { role: string; provenance: EffectiveRole["provenance"]; count: number }>();
  for (const entry of roles) {
    const key = JSON.stringify([entry.role, entry.provenance]);
    const existing = counts.get(key);
    if (existing) existing.count++;
    else counts.set(key, { role: entry.role, provenance: entry.provenance, count: 1 });
  }
  return [...counts.values()].sort((a, b) => comparePaths(a.role, b.role) || comparePaths(a.provenance, b.provenance));
}
