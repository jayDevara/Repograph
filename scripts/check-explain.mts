import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { explanationContext, sourceSummary } from "../lib/explanation-context.mts";
import { explain } from "../lib/explain.mts";
import type { Explanation } from "../lib/explanation-data.mts";
import { getCurrentRunTree } from "langsmith/traceable";
import { EXPLANATION_MODEL } from "../lib/ai-client.mts";
import { initialMapState, transition } from "../graph/state.mts";
import { foldModules } from "../graph/fold.mts";
import { readFile } from "node:fs/promises";
import { generatorInput, generatorMessages } from "../lib/explanation-generation.mts";
import { explanationInstructions } from "../lib/explanation-context.mts";
import { repositorySources } from "../lib/explanation-github.mts";

const temporaryDirectory = await realpath(tmpdir());
const root = await mkdtemp(join(temporaryDirectory, "repograph-explain-check-"));
const originalFetch = globalThis.fetch;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const sources = new Map([
  ["logic/task.ts", "import { value } from './value';\nexport const task = () => value;\n"],
  ["logic/value.ts", "import './deep';\nexport const value = 1;\n"],
  ["logic/deep.ts", "export const deep = 2;\n"],
  ["ui/call.ts", "import { task } from '../logic/task';\nexport const call = task;\n"],
]);
try {
  for (const [path, source] of sources) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), source);
  }
  const result = await parseRepository(root);
  const context = explanationContext(result, { kind: "file", path: "logic/task.ts" });
  assert.deepEqual(context.files.map((file) => file.path), ["logic/task.ts", "logic/value.ts", "ui/call.ts"]);
  assert.equal(context.edges.length, 2);
  assert(!context.files.some((file) => file.path === "logic/deep.ts"), "Graph walking must stop at direct neighbours.");
  assert(context.classify);
  const folder = explanationContext(result, { kind: "module", id: "logic" });
  assert.equal(folder.members.length, 3);
  assert.equal(folder.classify, false);
  assert.throws(() => explanationContext(result, { kind: "file", path: "missing.ts" }));
  assert.equal(explanationContext({ ...result, roles: [{ file: "logic/task.ts", role: "page" }] }, context.target).classify, false);
  const summary = sourceSummary(context.members[0], sources.get("logic/task.ts")!, true);
  assert.deepEqual(summary.exports, ["task"]);
  assert.deepEqual(sourceSummary({ ...context.members[0], language: "javascript", path: "helpers.cjs" },
    "module.exports = { named: 1 }; exports.extra = 2;", false).exports, ["default", "extra", "named"]);

  const storedCommit = "a".repeat(40);
  let advertisedCommit = storedCommit;
  let malformed = false;
  let sourceChanged = false;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    assert(!headers.has("Authorization"), "Public GitHub requests must be anonymous.");
    assert.equal(init?.cache, "no-store");
    if (url === "https://github.com/example/project.git/info/refs?service=git-upload-pack") {
      const type = "application/x-git-upload-pack-advertisement";
      assert.equal(headers.get("Accept"), type);
      const head = `${advertisedCommit} HEAD\0symref=HEAD:refs/heads/main\n`;
      const length = malformed ? "ffzz" : (head.length + 4).toString(16).padStart(4, "0");
      const advertisement = Buffer.from(`001e# service=git-upload-pack\n0000${length}${head}0000`);
      return new Response(new ReadableStream<Uint8Array>({ start(stream) {
        stream.enqueue(advertisement.subarray(0, 36));
        stream.enqueue(advertisement.subarray(36, 51));
        stream.enqueue(advertisement.subarray(51));
        stream.close();
      } }), { headers: { "Content-Type": type } });
    }
    const prefix = `https://raw.githubusercontent.com/example/project/${advertisedCommit}/`;
    assert(url.startsWith(prefix), `Unexpected GitHub request: ${url}`);
    const source = sources.get(url.slice(prefix.length));
    assert(source);
    return new Response(sourceChanged ? "changed source" : source);
  };
  const publicSources = repositorySources("https://github.com/example/project", storedCommit, context);
  assert.equal(await publicSources.staleness(), null);
  assert.deepEqual(await publicSources.contextSources(), context.files.map((file) =>
    sourceSummary(file, sources.get(file.path)!, context.members.includes(file))));
  advertisedCommit = "b".repeat(40);
  assert.match(await publicSources.staleness() ?? "", /moved beyond the analysed commit/);
  sourceChanged = true;
  assert.match(await publicSources.staleness() ?? "", /content changed.*logic\/task\.ts/);
  malformed = true;
  await assert.rejects(publicSources.staleness, /did not advertise a valid default-branch commit/);

  process.env.OPENROUTER_API_KEY = "fixture-key";
  process.env.LANGSMITH_API_KEY = "fixture-trace-key";
  process.env.LANGSMITH_ENDPOINT = "https://traces.invalid";
  process.env.LANGSMITH_TRACING = "true";
  process.env.LANGCHAIN_CALLBACKS_BACKGROUND = "false";
  const traces: Record<string, unknown>[] = [];
  const feedbacks: Record<string, unknown>[] = [];
  let modelCalls = 0;
  let modelOutput = JSON.stringify({ explanation: "Calls `logic/value.ts`. **Used by** `ui/call.ts`.", role: "util" });
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://openrouter.ai/")) {
      modelCalls++;
      const request: unknown = JSON.parse(String(init?.body));
      assert(request && typeof request === "object" && "model" in request && request.model === EXPLANATION_MODEL);
      assert(isRecord(request));
      assert("messages" in request);
      if (modelCalls === 1) assert.equal(JSON.stringify(request.messages), JSON.stringify(generatorMessages(generatorInput(context,
        context.files.map((file) => sourceSummary(file, sources.get(file.path)!, context.members.includes(file)))))));
      assert(!JSON.stringify(request.messages).includes("path_evidence"));
      return Response.json({ id: "fixture", model: EXPLANATION_MODEL,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: modelOutput } }],
        usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 } });
    }
    assert(url.startsWith("https://traces.invalid"), `Unexpected network request: ${url}`);
    if (url.includes("/sessions?")) return Response.json([{ id: "11111111-1111-4111-8111-111111111111", name: "repograph" }]);
    if (url.endsWith("/feedback")) {
      const data: unknown = JSON.parse(String(init?.body)); assert(isRecord(data)); feedbacks.push(data); return Response.json(data);
    }
    if (url.includes("/feedback/")) {
      const data = feedbacks.find((row) => row.id === url.split("/").at(-1)); assert(data); return Response.json(data);
    }
    if (url.endsWith("/info")) return Response.json({ batch_ingest_config: { use_multipart_endpoint: false } });
    const body = init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : init?.body;
    if (typeof body === "string") {
      const batch: unknown = JSON.parse(body);
      if (isRecord(batch)) traces.push(batch);
    }
    return Response.json({});
  };
  const cache = new Map<string, Explanation>();
  const traceIds: string[] = [];
  let stale: string | null = null;
  const inputSources = (entry: typeof context) => ({
    staleness: async () => stale,
    contextSources: async () => entry.files.map((file) => sourceSummary(file, sources.get(file.path)!, entry.members.includes(file))),
  });
  const store = {
    read: async (key: string) => { traceIds.push(getCurrentRunTree().id); return cache.get(key) ?? null; },
    write: async (key: string, value: Explanation) => { cache.set(key, value); },
  };
  const first = await explain(context, store, inputSources(context));
  const second = await explain(context, store, inputSources(context));
  assert(first.value && !first.cacheHit && second.cacheHit);
  assert.equal(modelCalls, 1);
  assert.equal(explanationInstructions, await readFile(new URL("../eval/prompts/current.txt", import.meta.url), "utf8"));
  assert(first.tracing.includes("recording confirmed") && second.tracing.includes("recording confirmed"));
  assert.deepEqual(feedbacks.slice(0, 2).map((row) => row.run_id), traceIds.slice(0, 2));
  assert.notEqual(traceIds[0], traceIds[1], "A cache hit needs its own traced cache read.");
  assert(traces.length > 0, "Trace delivery must occur before the request returns.");
  const serialized = JSON.stringify(traces);
  assert(serialized.includes("repograph.explain") && serialized.includes('"cache_hit":true') && serialized.includes('"path_evidence"') && serialized.includes('"path_evaluation"'));
  assert(serialized.includes('"run_type":"llm"'), "A cache miss must include a traced model call.");
  const runs: Record<string, unknown>[] = traces.flatMap((batch) => [batch.post, batch.patch].flatMap((items: unknown) =>
    Array.isArray(items) ? items.filter((item: unknown): item is Record<string, unknown> => typeof item === "object" && item !== null) : []));
  assert(runs.some((run) => run.id === traceIds[0]) && runs.some((run) => run.id === traceIds[1]));
  assert(runs.some((run) => run.parent_run_id === traceIds[0] && run.run_type === "llm"));
  assert(!runs.some((run) => run.trace_id === traceIds[1] && run.run_type === "llm"));

  const changed = explanationContext({ ...result, files: result.files.map((file) => file.path === "logic/value.ts" ? { ...file, contentHash: "b".repeat(64) } : file) }, context.target);
  await explain(changed, store, inputSources(changed));
  assert.equal(modelCalls, 2, "Changing neighbour contents must invalidate contextual prose.");
  stale = "Repository moved.";
  const outdated = await explain(context, store, inputSources(context));
  assert.equal(outdated.stale, stale);
  assert(outdated.value && outdated.cacheHit);
  assert(outdated.tracing.includes("recording confirmed"));
  const feedbackCount = feedbacks.length;
  const noProse = await explain(context, { ...store, read: async () => null }, inputSources(context));
  assert.equal(noProse.value, null); assert(noProse.tracing.includes("No prose: no path score"));
  assert.equal(feedbacks.length, feedbackCount);
  assert.equal(modelCalls, 2, "Stale context cannot produce a current explanation.");
  stale = null;
  modelOutput = JSON.stringify({ explanation: "Folder contents.", role: null });
  const folderReply = await explain(folder, store, inputSources(folder));
  assert.equal(folderReply.value?.role, null);
  const folderKeyCount = cache.size;
  modelOutput = JSON.stringify({ explanation: "Invalid role.", role: "controller" });
  await assert.rejects(explain(context, { read: async () => null, write: store.write }, inputSources(context)), /invalid explanation or role/);
  assert.equal(cache.size, folderKeyCount);
  await assert.rejects(explain(context, { read: async () => null, write: store.write }, { ...inputSources(context), contextSources: async () => [] }), /missing a parsed neighbour/);

  delete process.env.LANGSMITH_API_KEY;
  modelOutput = JSON.stringify({ explanation: "Available without tracing.", role: "util" });
  const untraced = await explain(context, { read: async () => null, write: async () => {} }, inputSources(context));
  assert.match(untraced.tracing, /unconfigured/);
  assert(untraced.value);
  const graph = foldModules(result.files, result.edges);
  const revealed = transition(graph, initialMapState, { type: "folder.reveal", id: "logic" });
  assert.deepEqual(revealed.selection, { kind: "module", id: "logic" });
  assert.equal(revealed.revealRevision, 1);
  console.log("Explanation checks passed: parsed neighbours, folder membership, cache traces, content invalidation, staleness, role allowlist, missing-context failure and optional tracing.");
} finally {
  globalThis.fetch = originalFetch;
  if (dirname(root) !== temporaryDirectory) throw new Error("Refusing to clean outside the temporary directory.");
  await rm(root, { recursive: true, force: true });
}
