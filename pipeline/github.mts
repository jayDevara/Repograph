import { createReadStream, createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { platform } from "node:process";
import { pipeline } from "node:stream/promises";
import { list, extract } from "tar";
import type { SkippedFile } from "../parser/types.mts";

export interface Repository {
  owner: string;
  name: string;
  url: string;
}

export class RepositoryUrlError extends Error {}

export function githubRepository(input: string): Repository {
  let url: URL;
  try { url = new URL(input.trim()); }
  catch { throw new RepositoryUrlError("Enter a public GitHub repository URL: https://github.com/owner/repository."); }
  const parts = url.pathname.replace(/\/$/, "").split("/").slice(1);
  const [owner, rawName] = parts;
  const name = rawName?.replace(/\.git$/i, "");
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port || url.username || url.password ||
    url.search || url.hash || parts.length !== 2 || !owner || !name ||
    !/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(owner) || !/^[a-z\d_.-]+$/i.test(name) || name === "." || name === "..") {
    throw new RepositoryUrlError("Use the repository root URL on https://github.com, without a branch, query or fragment.");
  }
  return { owner: owner.toLowerCase(), name: name.toLowerCase(), url: `https://github.com/${owner.toLowerCase()}/${name.toLowerCase()}` };
}

async function publicFetch(url: string, accept: string): Promise<Response> {
  const response = await fetch(url, {
    headers: { Accept: accept, "User-Agent": "Repograph" },
    cache: "no-store", signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404) throw new Error("Public GitHub repository not found (missing or private).");
    if (response.status === 403 || response.status === 429) throw new Error("GitHub refused the anonymous request or its public API rate limit was reached. Try again later.");
    throw new Error(`GitHub request failed (HTTP ${response.status}).`);
  }
  return response;
}

export async function fetchArchive(repository: Repository, workspace: string, pinnedCommit?: string) {
  // Resolve HEAD once, then download that immutable commit, even if the branch moves.
  const base = `https://api.github.com/repos/${repository.owner}/${repository.name}`;
  if (pinnedCommit !== undefined && !/^[a-f\d]{40}$/.test(pinnedCommit)) throw new Error("Invalid pinned public commit.");
  const commitSha = pinnedCommit ?? (await (await publicFetch(`${base}/commits/HEAD`, "application/vnd.github.sha")).text()).trim();
  if (!/^[a-f\d]{40}$/.test(commitSha)) throw new Error("GitHub did not return a valid commit SHA.");
  const archive = await publicFetch(`https://codeload.github.com/${repository.owner}/${repository.name}/tar.gz/${commitSha}`, "application/gzip");
  if (!archive.body) throw new Error("GitHub returned an empty archive response.");
  const archivePath = join(workspace, "repository.tar.gz");
  const reader = archive.body.getReader();
  async function* download() {
    let bytes = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) return;
        bytes += chunk.value.length;
        if (bytes > 100 * 1024 * 1024) throw new Error("Repository archive exceeds the 100 MiB download limit.");
        yield chunk.value;
      }
    } finally { await reader.cancel(); }
  }
  await pipeline(download(), createWriteStream(archivePath, { flags: "wx" }));
  return { archivePath, commitSha };
}

export async function selectArchive(archivePath: string, workspace: string) {
  const skippedFiles: SkippedFile[] = [];
  const names = new Set<string>();
  let root: string | undefined;
  let count = 0;
  let bytes = 0;
  // Preflight before writing anything. Links are counted, but never materialized or followed.
  const reader = list({ strict: true, onReadEntry(entry) {
    try {
      if (++count > 50_000 || (bytes += entry.size) > 500 * 1024 * 1024) throw new Error("Repository exceeds the extraction limit (50,000 entries or 500 MiB).");
      const path = entry.path.replace(/\/$/, "");
      const parts = path.split("/");
      if (parts.some((part) => !part || part === "." || part === ".." || /[\\:\x00]/.test(part))) throw new Error(`Unsafe archive path: ${entry.path}`);
      root ??= parts[0];
      if (parts[0] !== root) throw new Error("Archive has more than one repository root.");
      if (parts.length === 1 && entry.type !== "Directory") throw new Error("Archive repository root is not a directory.");
      if (platform === "win32" && parts.some((part) => /[<>"|?*]|[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
        throw new Error(`Archive path cannot be represented on Windows: ${entry.path}`);
      }
      const key = platform === "win32" ? path.toLowerCase() : path;
      if (names.has(key)) throw new Error(`Duplicate or case-colliding archive path: ${entry.path}`);
      names.add(key);
      if (entry.type === "SymbolicLink") {
        skippedFiles.push({ path: parts.slice(1).join("/"), reason: "symbolic-link", detail: "Archive symbolic link was not extracted or followed." });
      } else if (entry.type !== "File" && entry.type !== "Directory" && entry.type !== "OldFile") {
        throw new Error(`Unsupported archive entry ${entry.type}: ${entry.path}`);
      }
    } catch (error) { reader.abort(error instanceof Error ? error : new Error(String(error))); }
  } });
  await pipeline(createReadStream(archivePath), reader);
  if (!root) throw new Error("GitHub returned an empty repository archive.");
  const directory = join(workspace, "repository");
  await mkdir(directory);
  await extract({ file: archivePath, cwd: directory, strip: 1, strict: true, preservePaths: false,
    noChmod: true, noMtime: true, filter: (_path, entry) => "type" in entry && entry.type !== "SymbolicLink",
  });
  return { directory, skippedFiles };
}
