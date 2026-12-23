import { createAIModel, EXPLANATION_MODEL, EXPLANATION_PROJECT } from "./ai-client.mts";
import type { Client } from "langsmith";
import { explanationSchema } from "./explanation-data.mts";
import { explanationInstructions } from "./explanation-context.mts";
import type { ExplanationContext, sourceSummary } from "./explanation-context.mts";

export function generatorInput(context: ExplanationContext, summaries: ReturnType<typeof sourceSummary>[]) {
  const supplied = new Set(summaries.map((source) => source.path));
  if (supplied.size !== context.files.length || summaries.length !== context.files.length || context.files.some((file) => !supplied.has(file.path))) {
    throw new Error("Explanation context is missing a parsed neighbour. No model call was made.");
  }
  return { ...context.identity, sources: summaries };
}
export type GeneratorInput = ReturnType<typeof generatorInput>;
export const generatorMessages = (input: GeneratorInput, prompt = explanationInstructions) => [
  { role: "system", content: prompt }, { role: "user", content: JSON.stringify(input) },
];
export function validateExplanation(decoded: unknown, classify: boolean) {
  const validated = explanationSchema.safeParse(decoded);
  if (!validated.success || (classify ? validated.data.role === null : validated.data.role !== null)) {
    throw new Error("The model returned an invalid explanation or role. Nothing was cached; try again.");
  }
  return validated.data;
}
export function decodeExplanation(text: string, classify: boolean) {
  let decoded: unknown;
  try { decoded = JSON.parse(text); }
  catch { throw new Error("The model did not return a valid explanation. Nothing was cached; try again."); }
  return validateExplanation(decoded, classify);
}
export async function generateExplanation(input: GeneratorInput, options: { client?: Client; project?: string; prompt?: string; model?: string; onResponse?: () => void } = {}) {
  const model = createAIModel({ model: options.model ?? EXPLANATION_MODEL, client: options.client, project: options.project ?? EXPLANATION_PROJECT, maxTokens: 4096 });
  const response = await model.invoke(generatorMessages(input, options.prompt), { signal: AbortSignal.timeout(120000) });
  options.onResponse?.();
  if (response.response_metadata.finish_reason === "length") throw new Error("The model response was cut short. Nothing was cached; try Explain again.");
  const text = typeof response.content === "string" ? response.content : response.content
    .filter((block) => block.type === "text").map((block) => block.text).join("\n");
  return decodeExplanation(text, input.classify);
}
