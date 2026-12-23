import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAIModel } from "./ai-client.mts";
import { createDeepAgent } from "deepagents";
import { tool } from "langchain";
import { traceable, getCurrentRunTree } from "langsmith/traceable";
import type { Client } from "langsmith";
import { z } from "zod";

export const FIRST_AGENT_MODEL = "nvidia/nemotron-3.5-lightning:free";
export const FIRST_AGENT_PROJECT = "my-first-agent";
export const FIRST_AGENT_ENDPOINT = "https://eu.api.smith.langchain.com";

const instructions = `You are a calculator assistant. For every arithmetic step,
call the calculator tool and use its returned result. Never do arithmetic yourself.
For a multi-step expression, call the tool separately for each step in order.
Use only calculator; do not delegate, plan, or use filesystem tools.
Return only the final numerical result. If a calculation fails, explain the error.`;

const calculationSchema = z.object({
  operation: z.enum(["add", "subtract", "multiply", "divide"]),
  left: z.number().finite(),
  right: z.number().finite(),
});
type CalculationInput = z.infer<typeof calculationSchema>;

export function calculate(input: CalculationInput): number {
  const { operation, left, right } = calculationSchema.parse(input);
  if (operation === "divide" && right === 0) throw new Error("Cannot divide by zero.");
  const result = operation === "add" ? left + right
    : operation === "subtract" ? left - right
      : operation === "multiply" ? left * right : left / right;
  if (!Number.isFinite(result)) throw new Error("Calculation is outside the finite number range.");
  return result;
}

const cachedAnswerSchema = z.object({
  answer: z.string().min(1),
  calculations: z.array(calculationSchema.extend({ result: z.number().finite() })).min(1),
});

export function createFirstAgentRunner(client: Client, cacheDirectory: string) {
  return traceable(async ({ question }: { question: string }) => {
    const traceId = getCurrentRunTree().id;
    const cacheKey = createHash("sha256")
      .update(JSON.stringify({ version: 1, model: FIRST_AGENT_MODEL, instructions, question }))
      .digest("hex");
    const cachePath = join(cacheDirectory, `${cacheKey}.json`);

    // A hit must still have a trace, so the cache read belongs inside this wrapper.
    let cached: string | undefined;
    try {
      cached = await readFile(cachePath, "utf8");
    } catch (error: unknown) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    if (cached !== undefined) {
      const answer = cachedAnswerSchema.parse(JSON.parse(cached));
      return { ...answer, cacheHit: true, toolCalls: 0, traceId };
    }

    const calculations: z.infer<typeof cachedAnswerSchema>["calculations"] = [];
    const calculator = tool((input) => {
      const result = calculate(input);
      calculations.push({ ...input, result });
      return String(result);
    }, {
      name: "calculator",
      description: "Compute one arithmetic operation on two finite numbers. Division by zero fails.",
      schema: calculationSchema,
    });

    // One explicit model instance avoids falling back to an Anthropic credential.
    const model = createAIModel({
      model: FIRST_AGENT_MODEL,
      client, project: FIRST_AGENT_PROJECT,
      maxTokens: 2048,
    });
    const agent = createDeepAgent({
      name: "calculator-agent",
      model,
      tools: [calculator],
      systemPrompt: instructions,
    });
    const response = await agent.invoke({ messages: [{ role: "user", content: question }] }, {
      recursionLimit: 12,
      signal: AbortSignal.timeout(120_000),
    });
    const content = response.messages.at(-1)?.content;
    const answer = typeof content === "string" ? content.trim()
      : content?.filter((block) => block.type === "text")
        .map((block) => block.text).join("\n").trim();
    if (!answer) throw new Error("The model returned no answer.");
    if (calculations.length === 0) throw new Error("The model did not use the calculator; no answer was cached.");
    const result = cachedAnswerSchema.parse({ answer, calculations });
    await mkdir(cacheDirectory, { recursive: true });
    await writeFile(cachePath, JSON.stringify(result, null, 2), "utf8");
    return { ...result, cacheHit: false, toolCalls: calculations.length, traceId };
  }, {
    name: "my-first-agent",
    run_type: "chain",
    client,
    project_name: FIRST_AGENT_PROJECT,
    tracingEnabled: true,
    metadata: { model: FIRST_AGENT_MODEL, demo: "calculator" },
  });
}
