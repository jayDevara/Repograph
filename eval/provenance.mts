import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { hash, explanationInstructions } from "../lib/explanation-context.mts";
import { EXPLANATION_MODEL } from "../lib/ai-client.mts";
import { PATH_EVALUATOR_VERSION } from "../lib/path-checker.mts";
import { rubric } from "./judge.mts";
import { repositoryRoot } from "../scripts/environment.mts";

export const generationSettings = { model: EXPLANATION_MODEL, temperature: 0, maxTokens: 4096, maxRetries: 0,
  provider: { max_price: { prompt: "0", completion: "0" } }, reasoning: { effort: "none" } };
export const judgeSettings = { ...generationSettings, maxTokens: 512 };
export const generationKey = (task: string, input: unknown, prompt: string, model = EXPLANATION_MODEL) => hash(JSON.stringify({ task, input, prompt: hash(prompt), settings: { ...generationSettings, model } }));
export const judgeKey = (input: unknown, candidate: string) => hash(JSON.stringify({ task: "judge", input, candidate, rubric: hash(rubric), settings: judgeSettings }));
export async function currentPrompt() {
  const text = await readFile(new URL("./prompts/current.txt", import.meta.url), "utf8");
  const metadata = z.object({ sha256: z.string() }).parse(JSON.parse(await readFile(new URL("./prompts/current.json", import.meta.url), "utf8")));
  if (text !== explanationInstructions || hash(text) !== metadata.sha256) throw new Error("Production prompt differs from the archived Phase 11 baseline.");
  return text;
}
export async function previousPrompt() {
  const path = new URL("./prompts/previous.json", import.meta.url);
  let raw: string;
  try { raw = await readFile(path, "utf8"); }
  catch { throw new Error("not_ready: authentic historical prompt provenance missing (eval/prompts/previous.json and previous.txt)."); }
  const provenance = z.object({ revision: z.string().regex(/^[a-f\d]{40}$/), file: z.string().regex(/^[\w./-]+$/), sha256: z.string().regex(/^[a-f\d]{64}$/) }).strict().parse(JSON.parse(raw));
  const text = await readFile(new URL("./prompts/previous.txt", import.meta.url), "utf8");
  const historical = execFileSync("git", ["show", `${provenance.revision}:${provenance.file}`], { cwd: repositoryRoot, encoding: "utf8" });
  execFileSync("git", ["merge-base", "--is-ancestor", provenance.revision, "HEAD"], { cwd: repositoryRoot });
  if (hash(text) !== provenance.sha256 || !historical.includes(text) || text === explanationInstructions) throw new Error("Historical prompt is not verifiable as a distinct earlier version.");
  return { text, provenance };
}
export async function experimentProvenance() {
  const pkg = z.object({ dependencies: z.record(z.string(), z.string()), devDependencies: z.record(z.string(), z.string()) })
    .parse(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")));
  const versions: Record<string, string> = {};
  for (const dependency of ["next", "langsmith", "@langchain/core", "@langchain/openrouter", "ts-morph", "zod"]) {
    const installed = z.object({ version: z.string() }).parse(JSON.parse(await readFile(new URL(`../node_modules/${dependency}/package.json`, import.meta.url), "utf8")));
    versions[dependency] = installed.version;
  }
  return { revision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim(),
    dirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: repositoryRoot, encoding: "utf8" }).trim()),
    evaluatorVersion: PATH_EVALUATOR_VERSION, evaluatorHash: hash(await readFile(new URL("../lib/path-checker.mts", import.meta.url))),
    rubricHash: hash(rubric), generationSettings, judgeSettings, versions, declaredDependencies: pkg,
    lockHash: hash(await readFile(new URL("../pnpm-lock.yaml", import.meta.url))),
    generatorHash: hash(await readFile(new URL("../lib/explanation-generation.mts", import.meta.url))) };
}
