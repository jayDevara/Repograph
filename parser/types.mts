export type ImportKind = "import" | "re-export" | "dynamic-import";

export type SkipReason =
  | "excluded-directory"
  | "unsupported-extension"
  | "symbolic-link"
  | "read-error"
  | "syntax-error";

export interface ParsedFile {
  /** Repository-relative POSIX path. This is also the node's stable ID. */
  path: string;
  /** Immediate parent directory, or "." for a root-level file. */
  module: string;
  language: "typescript" | "javascript";
  lineCount: number;
  contentHash: string;
  fanIn: number;
  fanOut: number;
  /** Explicit CommonJS export names; "default" represents module.exports itself.
   * Absent in snapshots produced before CommonJS collection was introduced. */
  commonJsExports?: string[];
}

export interface Edge {
  source: string;
  target: string;
  kind: ImportKind;
}

export interface SkippedFile {
  path: string;
  reason: SkipReason;
  detail: string;
}

export interface ImportSite {
  source: string;
  kind: ImportKind;
  specifier: string | null;
  line: number;
  column: number;
  typeOnly: boolean;
  resolutionMode: "import" | "require" | null;
}

export type ImportOutcome = ImportSite &
  (
    | { status: "resolved"; target: string }
    | {
        status: "external";
        reason: "node-builtin" | "url" | "package-dependency" | "outside-repository";
        detail: string;
        target: string | null;
      }
    | { status: "excluded"; target: string; reason: SkipReason; detail: string }
    | {
        status: "unresolved";
        reason:
          | "module-not-found"
          | "non-literal-dynamic-import"
          | "non-literal-require"
          | "unsupported-import-equals"
          | "invalid-specifier"
          | "configuration-error"
          | "target-unreadable";
        detail: string;
      }
  );

export interface ImportCounts {
  total: number;
  resolved: number;
  external: number;
  excluded: number;
  unresolved: number;
}

export interface Coverage {
  files: {
    found: number;
    parsed: number;
    skipped: number;
    byReason: Record<SkipReason, number>;
  };
  modules: number;
  imports: ImportCounts;
  byKind: Record<ImportKind, ImportCounts>;
}

export interface ConfigurationDiagnostic {
  path: string;
  detail: string;
}

export interface FileRole {
  file: string;
  role: string;
}

export interface Route {
  file: string;
  method: string;
  path: string;
}

/** Versioned JSON contract. No source contents or database IDs. */
export interface ParseResult {
  schemaVersion: 1;
  root: string;
  adapter: string;
  roles: FileRole[];
  routes: Route[];
  files: ParsedFile[];
  edges: Edge[];
  imports: ImportOutcome[];
  skippedFiles: SkippedFile[];
  configurationDiagnostics: ConfigurationDiagnostic[];
  coverage: Coverage;
}
