import { posix } from "node:path";
import type { ts } from "ts-morph";
import type { Route } from "./types.mts";

export interface AdapterFile {
  path: string;
  language: "typescript" | "javascript";
}

/** Framework conventions belong in implementations, never in the parser. */
export interface RepositoryAdapter {
  readonly name: string;
  moduleForFile(file: Readonly<AdapterFile>): string;
  inspectFile?(file: Readonly<AdapterFile>, source: ts.SourceFile): { role: string; routes: Route[] };
  finishRoutes?(routes: Route[], incomplete: boolean): Route[];
}

export const genericAdapter: RepositoryAdapter = {
  name: "generic",
  moduleForFile: (file) => posix.dirname(file.path),
};
