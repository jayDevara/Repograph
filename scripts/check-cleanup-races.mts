import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isAnalysisId } from "../lib/analysis-progress.mts";

const token = process.env.SUPABASE_ACCESS_TOKEN;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!token || !url) throw new Error("Set the Supabase management settings in .env.local.");
const ref = new URL(url).hostname.split(".")[0];
const organization = `org_racecheck${randomUUID().replaceAll("-", "")}`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
async function sql(query: string): Promise<unknown> {
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Race fixture query failed (${response.status}): ${await response.text()}`);
  return response.json();
}
function field(value: unknown, key: string): unknown {
  assert(Array.isArray(value));
  const row: unknown = value.find((row: unknown) => row !== null && typeof row === "object" && key in row);
  assert(row && typeof row === "object" && key in row);
  return Reflect.get(row, key);
}
function reservation(value: unknown) {
  const result = field(value, "reservation");
  assert(result && typeof result === "object" && "id" in result && typeof result.id === "string" && isAnalysisId(result.id) &&
    "runId" in result && typeof result.runId === "string" && isAnalysisId(result.runId) && "started" in result && result.started === true);
  return { id: result.id, runId: result.runId };
}
function outcome(value: unknown) {
  const result = field(value, "outcome");
  assert(result && typeof result === "object" && "outcome" in result && typeof result.outcome === "string");
  return result.outcome;
}
try {
  for (const delayed of ["cleanup", "reservation"]) {
    const repository = `https://github.com/fixture/race-${delayed}`;
    const initial = reservation(await sql(`select public.reserve_analysis(${literal(organization)}, ${literal(repository)}) as reservation;`));
    await sql(`update public.analyses set status='failed',stage='failed' where id=${literal(initial.id)}::uuid and organization_id=${literal(organization)};`);
    const [failure, retry] = await Promise.all([
      sql(`${delayed === "cleanup" ? "select pg_sleep(0.2);" : ""} select public.fail_analysis(${literal(initial.id)}::uuid,${literal(organization)},${literal(initial.runId)}::uuid,'fetching','Race fixture') as outcome;`),
      sql(`${delayed === "reservation" ? "select pg_sleep(0.2);" : ""} select public.reserve_analysis(${literal(organization)},${literal(repository)}) as reservation;`),
    ]);
    assert(["deleted", "superseded"].includes(outcome(failure)));
    const current = reservation(retry);
    const state = await sql(`select count(*)::int as matching from public.analyses where id=${literal(current.id)}::uuid and organization_id=${literal(organization)} and run_id=${literal(current.runId)}::uuid and status='queued';`);
    assert.equal(field(state, "matching"), 1, "Concurrent failure cleanup cannot remove the retry's current run.");
  }
  for (const delayed of ["storage", "failure"]) {
    const initial = reservation(await sql(`select public.reserve_analysis(${literal(organization)},${literal(`https://github.com/fixture/race-${delayed}-commit`)}) as reservation;`));
    await sql(`update public.analyses set status='running',stage='storing',commit_sha=repeat('a',40) where id=${literal(initial.id)}::uuid and organization_id=${literal(organization)};`);
    const payload = JSON.stringify({ schemaVersion: 1, root: ".", adapter: "generic", files: [], edges: [], roles: [], routes: [] });
    const [completion, failure] = await Promise.allSettled([
      sql(`${delayed === "storage" ? "select pg_sleep(0.2);" : ""} select public.complete_analysis(${literal(initial.id)}::uuid,${literal(organization)},${literal(initial.runId)}::uuid,${literal(payload)}::jsonb);`),
      sql(`${delayed === "failure" ? "select pg_sleep(0.2);" : ""} select public.fail_analysis(${literal(initial.id)}::uuid,${literal(organization)},${literal(initial.runId)}::uuid,'storing','Client timeout fixture') as outcome;`),
    ]);
    assert(failure.status === "fulfilled");
    const result = outcome(failure.value);
    if (completion.status === "fulfilled") assert.equal(result, "completed");
    else {
      assert(completion.reason instanceof Error && /Analysis run is not ready for storage/.test(completion.reason.message));
      assert.equal(result, "deleted");
    }
    const current = await sql(`select coalesce((select status::text from public.analyses where id=${literal(initial.id)}::uuid and organization_id=${literal(organization)}),'absent') as state;`);
    assert.equal(field(current, "state"), completion.status === "fulfilled" ? "completed" : "absent");
  }
  console.log("Concurrent database checks passed: reservation versus cleanup, storage versus timeout cleanup, and both scheduling orders.");
} finally {
  if (!/^org_racecheck[a-f0-9]{32}$/.test(organization)) throw new Error("Refusing cleanup outside the synthetic test organization.");
  await sql(`delete from public.organizations where id=${literal(organization)};`);
}
