import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { create, Header } from "tar";
import { githubRepository, selectArchive } from "../pipeline/github.mts";
import { runPipeline } from "../pipeline/run.mts";
import { recoverRunWorkspaces } from "../pipeline/workspaces.mts";
import type { PipelineStore } from "../pipeline/run.mts";
import type { ParseResult } from "../parser/types.mts";

const workspace = await mkdtemp(join(tmpdir(), "repograph-check-"));
const originalFetch = globalThis.fetch;
const sha = "a".repeat(40);
try {
  assert.equal(githubRepository(" https://github.com/Owner/Repo.git/ ").url, "https://github.com/owner/repo");
  for (const url of ["http://github.com/a/b", "https://example.com/a/b", "https://github.com/a/b/tree/main", "https://x@github.com/a/b", "https://github.com/a/b?x=1", "https://github.com/a/b#main"]) {
    assert.throws(() => githubRepository(url));
  }
  const source = join(workspace, "snapshot");
  const longFolder = "folder".repeat(25);
  await mkdir(join(source, longFolder), { recursive: true });
  await writeFile(join(source, "entry.ts"), "export { value } from './target';\nimport('./absent');\n");
  await writeFile(join(source, "target.ts"), "export const value = 1;\n");
  await writeFile(join(source, longFolder, "long.ts"), "export const long = true;\n");
  await writeFile(join(source, "README.md"), "Unsupported source, counted.\n");
  const archivePath = join(workspace, "fixture.tar.gz");
  await create({ cwd: workspace, file: archivePath, gzip: true, portable: true }, ["snapshot"]);
  const archive = await readFile(archivePath);
  const requests: string[] = [];
  function mockGitHub(status = 200, archiveBody = archive) {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      requests.push(url);
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      if (status !== 200) return new Response(null, { status });
      if (url.endsWith("/commits/HEAD")) return new Response(sha);
      assert.equal(url, `https://codeload.github.com/owner/repo/tar.gz/${sha}`);
      return new Response(new Uint8Array(archiveBody));
    };
  }
  const stages: string[] = [];
  let stored: ParseResult | undefined;
  let failure: { stage: string; message: string } | undefined;
  const store: PipelineStore = {
    async stage(stage, _message, commitSha) {
      stages.push(stage);
      if (stage === "selecting") assert.equal(commitSha, sha);
    },
    async complete(result) { stored = result; },
    async fail(stage, message) { failure = { stage, message }; },
  };
  mockGitHub();
  await runPipeline(githubRepository("https://github.com/owner/repo"), store);
  assert.equal(failure, undefined);
  assert.deepEqual(stages, ["fetching", "selecting", "parsing", "storing"]);
  assert.ok(stored);
  assert.equal(stored.root, ".");
  assert.equal(stored.files.length, 3);
  assert.equal(stored.edges.length, 1);
  assert.equal(stored.coverage.imports.unresolved, 1);
  assert.equal(stored.coverage.files.skipped, 1);
  assert.equal(requests.length, 2);

  mockGitHub(404);
  await runPipeline(githubRepository("https://github.com/owner/repo"), store);
  assert.deepEqual(failure, { stage: "fetching", message: "Public GitHub repository not found (missing or private)." });
  mockGitHub();
  await runPipeline(githubRepository("https://github.com/owner/repo"), {
    ...store, async complete() { throw new Error("Storage rejected"); },
  });
  assert.deepEqual(failure, { stage: "storing", message: "Storage rejected" });
  await assert.rejects(runPipeline(githubRepository("https://github.com/owner/repo"), {
    ...store, async stage() { throw new Error("Database offline"); }, async fail() { throw new Error("Cannot record failure"); },
  }), /Cannot record failure/);
  const recoveryIdentity = { organizationId: `org_pipelinecheck${randomUUID().replaceAll("-", "")}`, analysisId: randomUUID(), runId: randomUUID() };
  mockGitHub(404);
  await assert.rejects(runPipeline(githubRepository("https://github.com/owner/repo"), {
    ...store, identity: recoveryIdentity, async fail() { throw new Error("Database cleanup unavailable"); },
  }), /Database cleanup unavailable/);
  const pending = await recoverRunWorkspaces(recoveryIdentity.organizationId, async () => assert.fail("Preview cannot finalize"), false);
  assert.equal(pending.length, 1, "A failed database finalization must leave a released recovery marker.");
  const recovered = await recoverRunWorkspaces(recoveryIdentity.organizationId, async (identity) => {
    assert.equal(identity.runId, recoveryIdentity.runId);
  }, true);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].removed, true);

  async function rawArchive(name: string, entries: { path: string; type: "Directory" | "SymbolicLink" | "File"; linkpath?: string; size?: number }[]) {
    const buffers: Buffer[] = [];
    for (const entry of entries) {
      const header = new Header({ ...entry, size: entry.size ?? 0, mode: 0o755 });
      header.encode();
      assert.ok(header.block);
      buffers.push(header.block);
    }
    const path = join(workspace, name);
    await writeFile(path, gzipSync(Buffer.concat([...buffers, Buffer.alloc(1024)])));
    return path;
  }
  const unsafe = await rawArchive("unsafe.tgz", [{ path: "snapshot/../escape.ts", type: "File" }]);
  await assert.rejects(selectArchive(unsafe, workspace), /Unsafe archive path/);
  const links = await rawArchive("links.tgz", [
    { path: "snapshot/", type: "Directory" },
    { path: "snapshot/link.ts", type: "SymbolicLink", linkpath: "../../outside.ts" },
  ]);
  const selected = await selectArchive(links, workspace);
  assert.deepEqual(selected.skippedFiles.map((file) => [file.path, file.reason]), [["link.ts", "symbolic-link"]]);
  await assert.rejects(readFile(join(selected.directory, "link.ts")), /ENOENT/);
  const tooMany = await rawArchive("over-entry-limit.tgz", [
    { path: "snapshot/", type: "Directory" },
    { path: "snapshot/large/", type: "Directory" },
    ...Array.from({ length: 49_999 }, (_, index) => ({ path: `snapshot/large/leaf${index}.ts`, type: "File" as const })),
  ]);
  const limitWorkspace = join(workspace, "limits");
  await mkdir(limitWorkspace);
  await assert.rejects(selectArchive(tooMany, limitWorkspace), /exceeds the extraction limit/);
  await assert.rejects(readdir(join(limitWorkspace, "repository")), /ENOENT/, "An oversized archive must fail before writing any source tree.");
  stored = undefined;
  failure = undefined;
  mockGitHub(200, await readFile(tooMany));
  await runPipeline(githubRepository("https://github.com/owner/repo"), store);
  assert.deepEqual(failure, { stage: "selecting", message: "Repository exceeds the extraction limit (50,000 entries or 500 MiB)." });
  assert.equal(stored, undefined, "A rejected archive cannot store a truncated graph.");
  const tooLarge = await rawArchive("over-byte-limit.tgz", [
    { path: "snapshot/", type: "Directory" },
    { path: "snapshot/large.ts", type: "File", size: 500 * 1024 * 1024 + 1 },
  ]);
  await assert.rejects(selectArchive(tooLarge, limitWorkspace), /exceeds the extraction limit/);
  await assert.rejects(readdir(join(limitWorkspace, "repository")), /ENOENT/);
  const atLimit = await rawArchive("at-entry-limit.tgz", [
    { path: "snapshot/", type: "Directory" },
    ...Array.from({ length: 49_999 }, (_, index) => ({ path: `snapshot/link${index}.ts`, type: "SymbolicLink" as const, linkpath: "../../outside.ts" })),
  ]);
  const boundary = await selectArchive(atLimit, limitWorkspace);
  assert.equal(boundary.skippedFiles.length, 49_999, "Exactly 50,000 archive entries remain accepted.");
  assert.deepEqual(await readdir(boundary.directory), [], "Accepted symlinks remain counted and unmaterialized.");
  console.log("Pipeline checks passed: URL validation, pinned archive, long paths, real edges, coverage, stage failures and unsafe/link extraction.");
  console.log("Extraction limit checks passed: exact 50,000-entry boundary, entry/byte rejection before extraction and no stored partial graph.");
} finally {
  globalThis.fetch = originalFetch;
  await rm(workspace, { recursive: true, force: true });
}
