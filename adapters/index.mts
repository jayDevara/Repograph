import { readFile } from "node:fs/promises";
import { posix, relative, sep } from "node:path";
import { genericAdapter } from "../parser/adapter.mts";
import type { RepositoryAdapter } from "../parser/adapter.mts";
import { createNextAdapter } from "./nextjs.mts";
import { createNestAdapter } from "./nestjs.mts";
import { reactAdapter } from "./react.mts";
import { expressAdapter } from "./express.mts";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** First declared dependency match wins, independent of directory iteration order. */
export async function detectAdapter(root: string, packageFiles: ReadonlySet<string>, directories: readonly string[]): Promise<RepositoryAdapter> {
  const packages: { directory: string; dependencies: Set<string> }[] = [];
  for (const path of [...packageFiles].sort()) {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!record(value)) throw new Error(`Invalid package manifest: ${path}`);
    const dependencies = new Set<string>();
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      if (record(value[field])) for (const name of Object.keys(value[field])) dependencies.add(name);
    }
    packages.push({ directory: posix.dirname(relative(root, path).split(sep).join("/")), dependencies });
  }
  const nextRoots = packages.filter((entry) => entry.dependencies.has("next")).map((entry) => entry.directory);
  if (nextRoots.length) return createNextAdapter(nextRoots, directories);
  if (packages.some((entry) => entry.dependencies.has("@nestjs/core"))) return createNestAdapter();
  if (packages.some((entry) => entry.dependencies.has("react"))) return reactAdapter;
  if (packages.some((entry) => entry.dependencies.has("express"))) return expressAdapter;
  return genericAdapter;
}
