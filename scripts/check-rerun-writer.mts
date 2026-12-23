import assert from "node:assert/strict";
import { createPipelineWriter } from "../pipeline/writer.mts";
import { githubRepository } from "../pipeline/github.mts";
import { calculateCoverage } from "../parser/coverage.mts";
import type { ParseResult } from "../parser/types.mts";

const id = "14753e25-ec01-4d3d-ba58-31b8ccd8d978";
const firstRun = "24753e25-ec01-4d3d-ba58-31b8ccd8d978";
const nextRun = "34753e25-ec01-4d3d-ba58-31b8ccd8d978";
const originalFetch = globalThis.fetch;
const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalKey = process.env.SUPABASE_SECRET_KEY;
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://writer.invalid";
process.env.SUPABASE_SECRET_KEY = "test-only-secret";
const requests: { url: URL; method: string; body: unknown }[] = [];
let rejectUpdate = false;
let rerunStarted = true;
let failureOutcome = "deleted";
let rejectFailure = false;
try {
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://writer.invalid", "Writer check must never reach a real database.");
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    requests.push({ url, method: init?.method ?? "GET", body });
    if (url.pathname.endsWith("/rpc/reserve_analysis")) return Response.json({ id, runId: firstRun, created: true, started: true });
    if (url.pathname.endsWith("/rpc/rerun_analysis")) return Response.json({ id, runId: nextRun, started: rerunStarted });
    if (url.pathname.endsWith("/rpc/complete_analysis")) return new Response(null, { status: 204 });
    if (url.pathname.endsWith("/rpc/fail_analysis")) return rejectFailure
      ? Response.json({ message: "Cleanup unavailable" }, { status: 503 }) : Response.json({ outcome: failureOutcome });
    if (url.pathname.endsWith("/analyses") && init?.method === "PATCH") {
      return rejectUpdate ? Response.json({ code: "PGRST116", message: "No matching active run" }, { status: 406 }) : Response.json({ id });
    }
    throw new Error(`Unexpected writer request: ${url.pathname}`);
  };
  const writer = createPipelineWriter("org_writercheck");
  assert.deepEqual(await writer.reserve(githubRepository("https://github.com/fixture/rerun")), { id, runId: firstRun, created: true, started: true });
  assert.deepEqual(await writer.rerun(id, firstRun), { id, runId: nextRun, started: true });
  rerunStarted = false;
  assert.deepEqual(await writer.rerun(id, firstRun), { id, runId: nextRun, started: false });
  for (const request of requests.filter((entry) => entry.url.pathname.endsWith("/rpc/rerun_analysis"))) {
    assert.deepEqual(request.body, { p_analysis_id: id, p_organization_id: "org_writercheck", p_expected_run_id: firstRun });
  }
  const store = writer.forAnalysis(id, nextRun);
  await store.stage("selecting", "Selecting fixture", "a".repeat(40));
  assert.equal(await store.fail("parsing", "Fixture failure"), "deleted");
  assert.deepEqual(requests.at(-1)?.body, { p_analysis_id: id, p_organization_id: "org_writercheck", p_run_id: nextRun, p_stage: "parsing", p_message: "Fixture failure" });
  for (const request of requests.filter((entry) => entry.method === "PATCH")) {
    assert.equal(request.url.searchParams.get("id"), `eq.${id}`);
    assert.equal(request.url.searchParams.get("organization_id"), "eq.org_writercheck");
    assert.equal(request.url.searchParams.get("run_id"), `eq.${nextRun}`, "Every stage/failure update must fence old workers.");
    assert.equal(request.url.searchParams.get("status"), "in.(queued,running)", "A late failure must not replace committed success.");
  }
  const result: ParseResult = { schemaVersion: 1, root: ".", adapter: "generic", roles: [], routes: [], files: [], edges: [], imports: [],
    skippedFiles: [], configurationDiagnostics: [], coverage: calculateCoverage([], [], []) };
  await store.complete(result);
  assert.deepEqual(requests.at(-1)?.body, { p_analysis_id: id, p_organization_id: "org_writercheck", p_run_id: nextRun, p_result: result });
  rejectUpdate = true;
  await assert.rejects(store.stage("parsing", "Old worker resumed"), /Could not update analysis run/);
  for (const outcome of ["superseded", "completed", "retained", "absent"]) {
    failureOutcome = outcome;
    assert.equal(await store.fail("parsing", "Old worker failure"), outcome);
  }
  rejectFailure = true;
  await assert.rejects(store.fail("parsing", "Cleanup unavailable"), /Could not finalize failed analysis/);
  console.log("Rerun writer checks passed: reservation generations, duplicate responses, organization scoping, stage/failure fencing and completion run IDs.");
} finally {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  if (originalKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
  else process.env.SUPABASE_SECRET_KEY = originalKey;
}
