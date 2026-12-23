import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRunWorkspace, recoverRunWorkspaces } from "../pipeline/workspaces.mts";

const temporaryDirectory = await realpath(tmpdir());
const root = await mkdtemp(join(temporaryDirectory, "repograph-workspace-check-"));
const identity = { organizationId: "org_workspacecheck", analysisId: "14753e25-ec01-4d3d-ba58-31b8ccd8d978", runId: "24753e25-ec01-4d3d-ba58-31b8ccd8d978" };
try {
  const active = await createRunWorkspace(identity, root);
  await active.setStage("parsing");
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => assert.fail("Active owner must be retained"), true, root)).length, 0);
  const abandoned = await createRunWorkspace(identity, root);
  const child = spawn(process.execPath, ["-e", "process.exit(0)"], { windowsHide: true, stdio: "ignore" });
  const deadPid = child.pid;
  await new Promise<void>((resolve, reject) => { child.on("error", reject); child.on("exit", () => resolve()); });
  assert(deadPid);
  const markerPath = join(abandoned.directory, "owner.json");
  const marker: unknown = JSON.parse(await readFile(markerPath, "utf8"));
  assert(marker && typeof marker === "object");
  await writeFile(markerPath, JSON.stringify({ ...marker, pid: deadPid }));
  assert.equal((await recoverRunWorkspaces("org_other", async () => assert.fail("Wrong organization"), true, root)).length, 0);
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => assert.fail("Preview must not finalize"), false, root)).length, 1);
  await assert.rejects(recoverRunWorkspaces(identity.organizationId, async () => { throw new Error("Database unavailable"); }, true, root), /Database unavailable/);
  assert((await readdir(abandoned.directory)).includes("owner.json"), "Failed finalization must retain files for retry.");
  const removed = await recoverRunWorkspaces(identity.organizationId, async (candidate) => {
    assert.equal(candidate.organizationId, identity.organizationId);
    assert.equal(candidate.analysisId, identity.analysisId);
    assert.equal(candidate.runId, identity.runId);
  }, true, root);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].removed, true);
  await assert.rejects(readdir(abandoned.directory), /ENOENT/);
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => assert.fail("Duplicate cleanup"), true, root)).length, 0);
  await active.remove();
  await active.remove();
  const released = await createRunWorkspace(identity, root);
  await released.release();
  await assert.rejects(released.setStage("parsing"), /cannot resume/);
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => {}, true, root)).length, 1,
    "A terminal owner can explicitly release cleanup for retry without waiting for its server process to exit.");
  const corrupt = await createRunWorkspace(identity, root);
  await writeFile(join(corrupt.directory, "owner.json"), "{}");
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => assert.fail("Unknown owner"), true, root)).length, 0);
  await corrupt.remove();
  const protectedDirectory = join(root, "preserve-target");
  await mkdir(protectedDirectory);
  await writeFile(join(protectedDirectory, "keep.txt"), "Keep this file.");
  await symlink(protectedDirectory, join(root, "run-junction"), "junction");
  assert.equal((await recoverRunWorkspaces(identity.organizationId, async () => assert.fail("A junction is not an owned workspace"), true, root)).length, 0);
  assert.equal(await readFile(join(protectedDirectory, "keep.txt"), "utf8"), "Keep this file.");
  console.log("Workspace checks passed: live owners, dead owners, organization scope, preview, failed-finalization retry, duplicate removal and invalid-owner retention.");
} finally {
  if (dirname(root) !== temporaryDirectory) throw new Error("Refusing cleanup outside the temporary test directory.");
  await rm(root, { recursive: true, force: true });
}
