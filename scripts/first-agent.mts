import { fileURLToPath } from "node:url";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { Client } from "langsmith";
import { confirmSubmittedTrace } from "../lib/first-agent-tracing.mts";
import {
  createFirstAgentRunner,
  FIRST_AGENT_ENDPOINT,
  FIRST_AGENT_MODEL,
  FIRST_AGENT_PROJECT,
} from "../lib/first-agent.mts";

async function main() {
  for (const key of ["OPENROUTER_API_KEY", "LANGSMITH_API_KEY"]) {
    if (!process.env[key]?.trim()) throw new Error(`Set ${key} in .env.local before running the demo.`);
  }
  // This example always targets the requested EU project, even if the shell has stale settings.
  process.env.LANGSMITH_ENDPOINT = FIRST_AGENT_ENDPOINT;
  process.env.LANGSMITH_PROJECT = FIRST_AGENT_PROJECT;
  process.env.LANGSMITH_TRACING = "true";
  process.env.LANGCHAIN_CALLBACKS_BACKGROUND = "false";
  if (process.env.LANGSMITH_AGENT_ID || process.env.LANGSMITH_AGENT_ENVIRONMENT) {
    throw new Error("Remove LANGSMITH_AGENT_ID and LANGSMITH_AGENT_ENVIRONMENT for this project-based demo.");
  }

  const question = process.argv.slice(2).join(" ").trim() || "What is (17 * 23) + 19?";
  const client = new Client({ apiUrl: FIRST_AGENT_ENDPOINT, timeout_ms: 15_000 });
  const run = createFirstAgentRunner(client,
    fileURLToPath(new URL("../.cache/first-agent/", import.meta.url)));

  console.log(`Model: ${FIRST_AGENT_MODEL}`);
  console.log(`Question: ${question}`);
  try {
    const result = await run({ question });
    console.log(`Cache: ${result.cacheHit ? "hit (no model call)" : "miss"}`);
    console.log(`Calculator calls this run: ${result.toolCalls}`);
    for (const step of result.calculations) {
      console.log(`  ${step.operation}(${step.left}, ${step.right}) = ${step.result}`);
    }
    console.log(`Answer: ${result.answer}`);
    try {
      await awaitAllCallbacks();
      await client.awaitPendingTraceBatches();
      // Keep verification mandatory, allowing time for a submitted trace to become readable.
      const project = await client.readProject({ projectName: FIRST_AGENT_PROJECT });
      const signal = AbortSignal.timeout(15_000);
      await confirmSubmittedTrace(() => client.runs.retrieve(result.traceId, {
        project_id: project.id,
      }, { signal, maxRetries: 0 }));
      const trace = await client.runs.getURL(result.traceId, {
        project_id: project.id,
        trace_id: result.traceId,
      });
      if (!trace.url) throw new Error("LangSmith did not return a trace URL.");
      console.log(`Trace: ${trace.url}`);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`The answer completed, but LangSmith trace verification failed: ${detail}`, { cause: error });
    }
  } finally {
    await awaitAllCallbacks();
    await client.awaitPendingTraceBatches();
  }
}

main().catch((error: unknown) => {
  let message = error instanceof Error ? error.message : String(error);
  for (const key of [process.env.OPENROUTER_API_KEY, process.env.LANGSMITH_API_KEY]) {
    if (key) message = message.replaceAll(key, "[redacted]");
  }
  console.error(`Agent failed: ${message}`);
  process.exitCode = 1;
});
