import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { hash, explanationInstructions } from "../lib/explanation-context.mts";
import { generatorMessages } from "../lib/explanation-generation.mts";
import { checkPaths } from "../lib/path-checker.mts";
import { evaluateProse } from "../lib/explanation-evaluation.mts";
import { recordPathFeedback } from "../lib/path-feedback.mts";
import { eligible, hideRole, exampleSchema, fingerprint, PREPARATION_VERSION } from "../eval/data.mts";
import { generationKey, judgeKey, currentPrompt, previousPrompt } from "../eval/provenance.mts";
import { loadAnchors, calibrate } from "../eval/calibration.mts";
import { roleReport, explanationReport, pairedReport, trafficGroups, ratio } from "../eval/report.mts";
import { evaluationClient, publishDataset, materialize } from "../eval/remote.mts";
import { runExperiment, runJudge } from "../eval/run.mts";
import { absentPathControl } from "../eval/traffic.mts";
import { dispatch, resolveManifestPath } from "../eval/commands.mts";
import { reserveRoleHoldout, roleTargetReached, selectRoleHoldout, targetContents } from "../eval/role-trial.mts";
import type { EvaluationRow } from "../eval/report.mts";

const temp = await realpath(tmpdir()), root = await mkdtemp(join(temp, "repograph-eval-check-"));
const originalFetch = globalThis.fetch, env = { ...process.env }, exitCode = process.exitCode;
const object = z.record(z.string(), z.unknown());
try {
  const manifestDirectory = join(root, "manifests");
  await assert.rejects(resolveManifestPath(undefined, manifestDirectory), /No prepared manifest.*pnpm eval:prepare/);
  await mkdir(manifestDirectory);
  await writeFile(join(manifestDirectory, "anchors.json"), "[]");
  await assert.rejects(resolveManifestPath(undefined, manifestDirectory), /No prepared manifest.*pnpm eval:prepare/);
  const manifestOne = join(manifestDirectory, `manifest-${"a".repeat(64)}.json`);
  const manifestTwo = join(manifestDirectory, `manifest-${"b".repeat(64)}.json`);
  await mkdir(join(manifestDirectory, `manifest-${"c".repeat(64)}.json`));
  await writeFile(manifestOne, "{}");
  assert.equal(await resolveManifestPath(undefined, manifestDirectory), manifestOne);
  await writeFile(manifestTwo, "{}");
  await assert.rejects(resolveManifestPath(undefined, manifestDirectory), /Multiple prepared manifests.*Pass one explicitly/);
  assert.equal(await resolveManifestPath(manifestTwo, manifestDirectory), manifestTwo);
  for (const command of ["publish", "roles", "roles-candidate", "roles-prepare", "calibrate", "compare"]) {
    await assert.rejects(dispatch(command, [manifestOne, manifestTwo]), /Usage:/);
    await assert.rejects(dispatch(command, ["--splice"]), /Usage:/);
  }
  assert.equal(await currentPrompt(), explanationInstructions);
  const input = { target: { kind: "file" as const, path: "src/a.tsx" }, members: ["src/a.tsx"],
    files: [{ path: "src/a.tsx", hash: hash("source"), role: "component" }], edges: [], classify: false,
    sources: [{ path: "src/a.tsx", exports: ["A"], firstLines: "export const A = () => <main />;", source: "export const A = () => <main />;" }] };
  const hidden = hideRole(input);
  assert.equal(hidden.files[0].role, null); assert(hidden.classify); assert.equal(input.files[0].role, "component");
  assert.deepEqual(["component", "hook", "service", "model", "utility", "configuration", "util", "config", "page", "typescript"].map(eligible),
    [true, true, true, true, false, false, false, false, false, false]);
  const example = exampleSchema.parse({ id: hash("synthetic-fixture"), repository: "https://github.com/fixture/assertion-only", commit: "a".repeat(40),
    adapter: "react", preparationVersion: PREPARATION_VERSION, inputHash: hash(JSON.stringify(hidden)), task: "role", input: hidden,
    evidence: { allowed: ["src/a.tsx"], external: [], routes: [] }, reference: { role: "component" }, tags: [],
    attribution: "Synthetic terminal assertion fixture; never published to the real workspace." });
  const plannedRoles = Array.from({ length: 32 }, (_, index) => ({ ...example, id: hash(`role-threshold-${index}`) }));
  const roleAnswers: EvaluationRow[] = plannedRoles.map((row) => ({ id: row.id, providerCompleted: true, replay: false,
    value: { explanation: "Synthetic terminal assertion only.", role: "component" } }));
  const withWrong = (count: number) => roleAnswers.map((row, index) => index < count ? {
    ...row, value: { explanation: "Synthetic terminal assertion only.", role: "service" as const },
  } : row);
  assert(roleTargetReached(plannedRoles, withWrong(2)), "30/32 exceeds the 93% target.");
  assert(!roleTargetReached(plannedRoles, withWrong(3)), "29/32 must not be rounded up to passing.");
  assert(!roleTargetReached(plannedRoles, roleAnswers.slice(1)), "Missing answers cannot pass.");
  assert(!roleTargetReached(plannedRoles, roleAnswers.map((row, index) => index ? row : { ...row, value: undefined })), "Malformed answers cannot pass.");
  assert(!roleTargetReached(plannedRoles, roleAnswers.map((row) => ({ ...row, id: plannedRoles[0].id }))), "Duplicate identities cannot pass.");
  assert.deepEqual([...targetContents([example])], [hidden.files[0].hash]);
  assert.throws(() => selectRoleHoldout([], [example]), /coverage unavailable/);
  const holdoutReservation = join(root, "holdout-reservation.json"), reserved = { candidatePromptHash: hash("candidate"), candidateModel: "fixture-model", holdoutFingerprint: hash("holdout") };
  await reserveRoleHoldout(holdoutReservation, reserved);
  await reserveRoleHoldout(holdoutReservation, reserved);
  await assert.rejects(reserveRoleHoldout(holdoutReservation, { ...reserved, candidatePromptHash: hash("changed candidate") }), /already evaluated/);
  await assert.rejects(reserveRoleHoldout(holdoutReservation, { ...reserved, candidateModel: "changed-model" }), /already evaluated/);
  assert.deepEqual(JSON.parse(await readFile(holdoutReservation, "utf8")), reserved);
  const rolePolicy = await readFile(new URL("../eval/prompts/role-policy.txt", import.meta.url), "utf8");
  assert(!rolePolicy.includes(input.target.path), "The policy cannot contain assertion answers.");
  assert.notEqual(generationKey("role", hidden, explanationInstructions + rolePolicy), generationKey("role", hidden, explanationInstructions));
  assert.equal(JSON.parse(generatorMessages(hidden)[1].content).files[0].role, null);
  assert.equal(generationKey("role", hidden, explanationInstructions), generationKey("role", structuredClone(hidden), explanationInstructions));
  assert.notEqual(generationKey("role", hidden, explanationInstructions), generationKey("explanation", hidden, explanationInstructions));
  assert.notEqual(generationKey("role", hidden, explanationInstructions), generationKey("role", hidden, "retired fixture"));
  assert.equal(generationKey("role", hidden, explanationInstructions), generationKey("role", hidden, explanationInstructions, "nvidia/nemotron-3.5-lightning-20260807:free"));
  assert.notEqual(generationKey("role", hidden, explanationInstructions), generationKey("role", hidden, explanationInstructions, "fixture-candidate-model"));
  assert.notEqual(judgeKey(hidden, "one"), judgeKey(hidden, "two"));
  assert.notEqual(judgeKey(hidden, "one"), generationKey("role", hidden, explanationInstructions));
  assert.equal(ratio(0, 0), null);
  assert.equal(roleReport([example], []).accuracy, null);
  const invalid: EvaluationRow = { id: example.id, providerCompleted: true, replay: false, roleRecording: "confirmed", error: "Invalid model output" };
  assert.equal(roleReport([example], [invalid]).accuracy, 0);
  assert.equal(roleReport([example], [invalid]).status, "complete", "Measured invalid outputs are completed wrong predictions.");
  assert.equal(roleReport([example], [{ ...invalid, providerCompleted: false }]).accuracy, null);
  assert.equal(explanationReport([example], []).judgeCoverage, null);
  assert.equal(pairedReport([example], [], []).pairedCount, 0);
  assert.equal(pairedReport([example], [], []).current.status, "unavailable");
  assert.deepEqual(pairedReport([example], [], []).excluded, [example.id]);
  assert.equal(trafficGroups([]).generated.coverage, null);
  assert(absentPathControl("A small helper.", example.evidence).passed);
  assert.equal(evaluateProse("valid", { get allowed(): string[] { throw new Error("forced checker failure"); }, external: [], routes: [] }).score, null);

  // Test Next's exact precedence in isolated processes so its one-time env cache cannot leak.
  const fixtureEnv = join(root, "environment"); await mkdir(fixtureEnv);
  for (const [name, text] of Object.entries({ ".env": "EVAL_BASE=base\nEVAL_LAYER=base\n", ".env.local": "EVAL_LOCAL=yes\nEVAL_LAYER=local\n",
    ".env.development": "EVAL_MODE=development\n", ".env.development.local": "EVAL_LAYER=development-local\n",
    ".env.production": "EVAL_MODE=production\n", ".env.test": "EVAL_MODE=test\n" })) await writeFile(join(fixtureEnv, name), text);
  const loader = new URL("./environment.mts", import.meta.url).href;
  for (const mode of [undefined, "development", "production", "test"]) {
    const childEnv: NodeJS.ProcessEnv = { ...env };
    Reflect.deleteProperty(childEnv, "NODE_ENV");
    if (mode) Object.assign(childEnv, { NODE_ENV: mode });
    const code = `import {loadEnvironment,repositoryRoot} from ${JSON.stringify(loader)}; loadEnvironment(${JSON.stringify(fixtureEnv)}); console.log(JSON.stringify({mode:process.env.NODE_ENV,layer:process.env.EVAL_LAYER,local:process.env.EVAL_LOCAL??null,root:repositoryRoot}));`;
    const result = object.parse(JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, env: childEnv, encoding: "utf8" })));
    assert.equal(result.mode, mode ?? "development");
    assert.equal(result.layer, !mode || mode === "development" ? "development-local" : mode === "test" ? "base" : "local");
    assert.equal(result.local, mode === "test" ? null : "yes");
    assert.equal(result.root, new URL("../", import.meta.url).pathname.replace(/^\/(\w:)/, "$1").replaceAll("/", "\\"));
  }
  const shellEnv: NodeJS.ProcessEnv = { ...env, NODE_ENV: "production", EVAL_LAYER: "shell" };
  const shellCode = `import {loadEnvironment} from ${JSON.stringify(loader)}; loadEnvironment(${JSON.stringify(fixtureEnv)}); console.log(process.env.EVAL_LAYER);`;
  assert.equal(execFileSync(process.execPath, ["--input-type=module", "-e", shellCode], { cwd: root, env: shellEnv, encoding: "utf8" }).trim(), "shell");

  Object.assign(process.env, { OPENROUTER_API_KEY: "fixture", LANGSMITH_API_KEY: "fixture", LANGSMITH_ENDPOINT: "https://eval.invalid",
    LANGSMITH_WORKSPACE_ID: "11111111-1111-4111-8111-111111111111", LANGSMITH_TRACING: "true", LANGCHAIN_CALLBACKS_BACKGROUND: "false", LANGSMITH_PROJECT: "calculator-demo" });
  const sessionId = "22222222-2222-4222-8222-222222222222", datasetId = "33333333-3333-4333-8333-333333333333";
  const feedbacks: Record<string, unknown>[] = [], traces: Record<string, unknown>[] = [], examples: Record<string, unknown>[] = [];
  let datasetName = "", modelCalls = 0, modelOutput = JSON.stringify({ explanation: "Renders `src/a.tsx`.", role: "component" });
  const requestedModels: string[] = [];
  let providerFails = false, quotaFails = false, failPublicationAfter = Infinity, judgeFails = false, judgeCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = init?.method ?? "GET";
    if (url.hostname === "openrouter.ai") {
      const request = object.parse(JSON.parse(String(init?.body)));
      requestedModels.push(z.string().parse(request.model));
      if (request.max_tokens === 512 || request.max_completion_tokens === 512) {
        judgeCalls++;
        assert(!JSON.stringify(request.messages).includes("calculator-demo"));
      } else modelCalls++;
      if (providerFails) throw new Error("Fixture transport failure");
      if (quotaFails) throw new Error("Rate limit exceeded: free-models-per-day");
      const isJudge = request.max_tokens === 512 || request.max_completion_tokens === 512;
      return Response.json({ id: "fixture", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant",
        content: isJudge ? judgeFails ? "not JSON" : JSON.stringify({ specific_enough: true, reason: "Names the source responsibility." }) : modelOutput } }],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
    }
    assert.equal(url.origin, "https://eval.invalid", `No real outbound request is permitted: ${url}`);
    assert.notEqual(method, "DELETE");
    if (url.pathname === "/info") return Response.json({ batch_ingest_config: { use_multipart_endpoint: false }, instance_flags: { dataset_examples_multipart_enabled: true } });
    if (url.pathname === "/sessions") {
      if (method === "POST") { const body = object.parse(JSON.parse(String(init?.body))); return Response.json({ ...body, id: sessionId }); }
      return Response.json([{ id: sessionId, name: url.searchParams.get("name") }]);
    }
    if (url.pathname === "/feedback" && method === "POST") {
      const body = object.parse(JSON.parse(String(init?.body))); assert.equal(body.session_id, sessionId); feedbacks.push(body); return Response.json(body);
    }
    if (url.pathname.startsWith("/feedback/")) return Response.json(feedbacks.find((row) => row.id === url.pathname.split("/").at(-1)));
    if (url.pathname === "/datasets") {
      if (method === "POST") { const body = object.parse(JSON.parse(String(init?.body))); datasetName = String(body.name); return Response.json({ ...body, id: datasetId }); }
      return Response.json(datasetName ? [{ name: datasetName, id: datasetId }] : []);
    }
    if (url.pathname.endsWith("/version")) return Response.json({ as_of: "2026-11-29T00:00:00+00:00" });
    if (url.pathname.includes(`/datasets/${datasetId}/examples`)) {
      if (examples.length >= failPublicationAfter) return Response.json({ error: "forced partial publication" }, { status: 503 });
      assert(init?.body instanceof FormData);
      const entries = [...init.body.entries()], main = entries.find(([name]) => !name.includes(".")); assert(main);
      const id = main[0];
      async function part(name: string) { const value = entries.find(([key]) => key === name)?.[1]; assert(value instanceof Blob); return JSON.parse(await value.text()); }
      examples.push({ id, ...object.parse(await part(id)), inputs: await part(`${id}.inputs`), outputs: await part(`${id}.outputs`) });
      return Response.json({ example_ids: [id], count: 1 });
    }
    if (url.pathname === "/examples") return Response.json(examples);
    if (url.pathname.startsWith("/examples/")) return Response.json(examples.find((row) => row.id === url.pathname.split("/").at(-1)));
    if (url.pathname.includes("/runs")) {
      const body = init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : init?.body;
      if (typeof body === "string") traces.push(object.parse(JSON.parse(body)));
      return Response.json({});
    }
    throw new Error(`Unmocked request: ${url}`);
  };
  const path = checkPaths("Renders `src/a.tsx`.", example.evidence);
  const rootId = "44444444-4444-4444-8444-444444444444";
  assert.equal(await recordPathFeedback(rootId, "expected-project", path), "confirmed");
  assert.equal(feedbacks[0].run_id, rootId);
  let timedOutSignal: AbortSignal | null | undefined;
  const started = performance.now();
  assert.equal(await recordPathFeedback(rootId, "slow-project", path, { deadlineMs: 20, fetch: async (_input, init) => {
    timedOutSignal = init?.signal;
    return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
  } }), "unconfirmed");
  assert(timedOutSignal?.aborted); assert(performance.now() - started < 500);
  assert.equal(await recordPathFeedback(rootId, "bad-project", path, { fetch: async () => Response.json({}, { status: 500 }) }), "unconfirmed");
  assert.equal(await recordPathFeedback(rootId, "bad-project", path, { enabled: false }), "unavailable");
  const countBeforeUnscored = feedbacks.length;
  assert.equal(await recordPathFeedback(rootId, "expected-project", { ...path, status: "checker_error", score: null }), "not_scored");
  assert.equal(feedbacks.length, countBeforeUnscored, "Checker failure cannot produce passing feedback.");
  let posts = 0, totalSignal: AbortSignal | null | undefined;
  assert.equal(await recordPathFeedback(rootId, "whole-deadline", path, { deadlineMs: 35, fetch: async (input, init) => {
    totalSignal = init?.signal;
    if (init?.method === "POST") posts++;
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    if (String(input).includes("/sessions")) return Response.json([{ id: sessionId, name: "whole-deadline" }]);
    return Response.json({});
  } }), "unconfirmed");
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  assert.equal(posts, 1); assert(totalSignal?.aborted, "One deadline must include project resolution and submission, and cancel later work.");
  const transport = evaluationClient();
  const second = { ...example, id: hash("second-fixture") };
  failPublicationAfter = 1;
  await assert.rejects(publishDataset(transport.client, "fixture", [example, second]), /AbortError/);
  assert.equal(examples.length, 1);
  failPublicationAfter = Infinity;
  const clean = evaluationClient();
  await publishDataset(clean.client, "fixture", [example, second]); assert.equal(examples.length, 2);
  await publishDataset(clean.client, "fixture", [example, second]); assert.equal(examples.length, 2);
  const materialized = await materialize(clean.client, "fixture", [example, second]);
  assert.equal(materialized.fingerprint, fingerprint([example, second]));
  assert.deepEqual(materialized.rows, [example, second]);
  const common = { task: "role" as const, rows: [example], client: clean.client, telemetryFailed: clean.failed,
    cache: join(root, "cache"), reports: join(root, "reports"), datasetId, datasetVersion: materialized.version,
    fingerprint: fingerprint([example]), name: "fixture", judgeAnswers: false };
  const first = await runExperiment(common), replay = await runExperiment(common);
  assert.equal(modelCalls, 1); assert.equal(first.rows[0].replay, false); assert.equal(replay.rows[0].replay, true);
  assert.equal(replay.report.status, "complete");
  const traceText = JSON.stringify(traces);
  assert(traceText.includes('"cache_hit":true') && traceText.includes(first.project) && traceText.includes(replay.project));
  assert(!traceText.includes('"session_name":"calculator-demo"'));
  const modelVariant = await runExperiment({ ...common, model: "fixture-candidate-model" });
  assert.equal(modelCalls, 2, "A different model cannot reuse the baseline model's generation cache.");
  assert.equal(requestedModels.at(-1), "fixture-candidate-model", "The recorded candidate model must be the one actually requested.");
  assert.equal(modelVariant.rows[0].replay, false);
  const variantReport = object.parse(JSON.parse(await readFile(join(root, "reports", `${modelVariant.project}.json`), "utf8")));
  assert.equal(object.parse(object.parse(variantReport.provenance).generationSettings).model, "fixture-candidate-model");
  assert.equal((await runExperiment({ ...common, model: "fixture-candidate-model" })).rows[0].replay, true);
  assert.equal(modelCalls, 2);
  modelOutput = JSON.stringify({ explanation: "Wrong role", role: null });
  const wrong = await runExperiment({ ...common, prompt: "fixture-invalid-output" });
  assert.equal(wrong.rows[0].providerCompleted, true); assert.equal(wrong.rows[0].value, undefined);
  assert.equal(roleReport([example], wrong.rows).accuracy, 0);
  providerFails = true;
  const missing = await runExperiment({ ...common, prompt: "fixture-transport-failure" });
  assert.equal(missing.rows[0].providerCompleted, false); assert.equal(roleReport([example], missing.rows).accuracy, null);
  assert.equal(missing.report.status, "partial"); providerFails = false;
  quotaFails = true;
  const beforeQuota = modelCalls;
  const quota = await runExperiment({ ...common, rows: [example, second], prompt: "fixture-daily-quota" });
  assert.equal(modelCalls - beforeQuota, 1, "An exhausted daily account quota must stop further model attempts.");
  assert.equal(quota.interrupted, true);
  assert.equal(quota.rows.length, 1);
  assert.equal(quota.report.missing.length, 2);
  assert.equal(quota.report.status, "partial");
  quotaFails = false;
  judgeFails = true;
  await assert.rejects(runJudge(example, "candidate", clean.client, first.project, common.cache));
  judgeFails = false;
  const judgment = await runJudge(example, "candidate", clean.client, first.project, common.cache);
  assert(judgment.judgment.specific_enough); assert(!judgment.replay);
  assert((await runJudge(example, "candidate", clean.client, first.project, common.cache)).replay);
  assert.equal(judgeCalls, 2, "Invalid judge output must not be cached; a valid replay makes no model call.");
  const folderInput = { ...hidden, target: { kind: "module" as const, id: "src" }, classify: false };
  const folderExample = exampleSchema.parse({ ...example, id: hash("folder-assertion-fixture"), task: "explanation", reference: {},
    input: folderInput, inputHash: hash(JSON.stringify(folderInput)), evidence: { ...example.evidence, allowed: ["src/a.tsx", "src"] } });
  const syntheticAnchors = [example, folderExample].flatMap((row) => ["useful", "generic", "unsupported"].map((category) => ({
    exampleId: row.id, inputHash: row.inputHash, kind: row.input.target.kind, category,
    candidate: `Synthetic assertion only: ${row.input.target.kind}/${category}`, specific_enough: category === "useful",
    review: { reviewer: "synthetic terminal fixture, not a real reviewed anchor", reviewedAt: "2026-11-29T00:00:00Z", independentFacts: true, independentLabels: true },
  })));
  const anchorFile = join(root, "synthetic-anchors.json"); await writeFile(anchorFile, JSON.stringify(syntheticAnchors));
  const anchors = await loadAnchors(anchorFile, [example, folderExample]);
  assert.equal(await calibrate(anchors, [example, folderExample], clean.client, clean.failed, common.cache, common.reports), false,
    "Disagreement must leave the judge uncalibrated; synthetic anchors never establish real readiness.");
  const failedJudge = explanationReport([example], [{ ...first.rows[0], judgeError: "Invalid judgment" }]);
  assert.equal(failedJudge.usefulness, null); assert.equal(failedJudge.judgeCoverage, 0); assert.equal(failedJudge.status, "partial");
  await assert.rejects(loadAnchors(join(root, "missing-anchors.json"), [example]), /human-reviewed/);
  await assert.rejects(previousPrompt(), /historical prompt/);
  assert.equal(await readFile(new URL("../eval/prompts/current.txt", import.meta.url), "utf8"), explanationInstructions);
  console.log("Eval assertions passed: env precedence, role hiding, prompt parity, cache traces/keys, root feedback, deadline cancellation, partial publication, provider/judge failures and unavailable denominators. No real outbound requests.");
} finally {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env); process.exitCode = exitCode;
  if (dirname(root) !== temp) throw new Error("Refusing cleanup outside temporary directory.");
  await rm(root, { recursive: true, force: true });
}
