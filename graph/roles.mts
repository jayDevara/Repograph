import type { FileRole, ParsedFile } from "../parser/types.mts";

export const genericRole = (role: string | undefined) => !role || role === "typescript" || role === "javascript";
export type RoleProvenance = "convention" | "ai" | "unidentified";
export interface EffectiveRole extends FileRole { provenance: RoleProvenance }
export interface RoleEvidence extends FileRole { contentHash: string; model: string; cacheId: string }

/** Storage readers validate cache model/hash; Ask additionally freezes that evidence. */
export function effectiveRoles(files: readonly ParsedFile[], conventions: readonly FileRole[], verifiedOverlay: readonly FileRole[]): EffectiveRole[] {
  const base = new Map(conventions.map((entry) => [entry.file, entry.role]));
  const overlay = new Map(verifiedOverlay.map((entry) => [entry.file, entry.role]));
  return files.map((file) => {
    const role = base.get(file.path);
    if (!genericRole(role)) return { file: file.path, role: role ?? file.language, provenance: "convention" };
    const inferred = overlay.get(file.path);
    return inferred ? { file: file.path, role: inferred, provenance: "ai" }
      : { file: file.path, role: role ?? file.language, provenance: "unidentified" };
  });
}

export function validateRoleEvidence(files: readonly ParsedFile[], evidence: readonly RoleEvidence[], model: string) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const seen = new Set<string>();
  for (const entry of evidence) {
    if (seen.has(entry.file) || byPath.get(entry.file)?.contentHash !== entry.contentHash || entry.model !== model || !entry.cacheId) {
      throw new Error("Invalid frozen role evidence");
    }
    seen.add(entry.file);
  }
  return evidence;
}

export function roleCounts(roles: readonly FileRole[]) {
  const counts = new Map<string, number>();
  for (const entry of roles) counts.set(entry.role, (counts.get(entry.role) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([role, count]) => ({ role, count }));
}

export function filesByRole(files: readonly ParsedFile[], roles: readonly FileRole[], role: string) {
  const matches = new Set(roles.filter((entry) => entry.role === role).map((entry) => entry.file));
  return files.filter((file) => matches.has(file.path));
}
