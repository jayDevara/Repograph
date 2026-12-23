import { readdir, realpath, stat } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import type { SkippedFile } from "./types.mts";

export interface SourceEntry {
  path: string;
  absolutePath: string;
  language: "typescript" | "javascript";
}

const excludedDirectories = new Set(["node_modules", "dist", "build", "out", "coverage"]);
const typescriptExtensions = new Set([".ts", ".tsx", ".mts", ".cts"]);
const javascriptExtensions = new Set([".js", ".jsx", ".mjs", ".cjs"]);

export function repositoryPath(root: string, absolutePath: string): string {
  return relative(root, absolutePath).split(sep).join("/");
}

export async function walkRepository(directory: string) {
  const root = await realpath(resolve(directory));
  if (!(await stat(root)).isDirectory()) throw new Error(`Not a directory: ${directory}`);
  const sources: SourceEntry[] = [];
  const skippedFiles: SkippedFile[] = [];
  const configurationFiles = new Set<string>();
  const packageFiles = new Set<string>();
  const directories: string[] = [];

  async function walk(absoluteDirectory: string, excludedBy?: string): Promise<void> {
    // Count excluded trees too, without reading contents or following links. This
    // makes the file accounting complete rather than hiding dependency/build files.
    const entries = await readdir(absoluteDirectory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolutePath = join(absoluteDirectory, entry.name);
      const path = repositoryPath(root, absolutePath);
      if (entry.isSymbolicLink()) {
        skippedFiles.push({ path, reason: "symbolic-link", detail: "Symbolic links are not followed (including directory links)." });
      } else if (entry.isDirectory()) {
        const exclusion = excludedBy ?? (
          entry.name.startsWith(".") || excludedDirectories.has(entry.name) ? path : undefined
        );
        if (!exclusion) directories.push(path);
        await walk(absolutePath, exclusion);
      } else if (excludedBy) {
        skippedFiles.push({ path, reason: "excluded-directory", detail: `Inside excluded directory: ${excludedBy}` });
      } else if (!entry.isFile()) {
        skippedFiles.push({ path, reason: "unsupported-extension", detail: "Not a regular file." });
      } else {
        if (entry.name === "tsconfig.json" || entry.name === "jsconfig.json") configurationFiles.add(absolutePath);
        if (entry.name === "package.json") packageFiles.add(absolutePath);
        const extension = extname(entry.name);
        const language = typescriptExtensions.has(extension) ? "typescript" : javascriptExtensions.has(extension) ? "javascript" : null;
        if (language) sources.push({ path, absolutePath, language });
        else skippedFiles.push({ path, reason: "unsupported-extension", detail: `Unsupported source extension: ${extension || "(none)"}` });
      }
    }
  }

  // An unreadable directory aborts: claiming its unknown file count would be false.
  await walk(root);
  return { root, sources, skippedFiles, configurationFiles, packageFiles, directories };
}
