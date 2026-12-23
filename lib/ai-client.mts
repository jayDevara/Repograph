import { ChatOpenRouter } from "@langchain/openrouter";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
import type { Client } from "langsmith";

export const EXPLANATION_MODEL = "nvidia/nemotron-3.5-lightning:free";
export const EXPLANATION_PROJECT = "repograph";

// All application and demo model construction goes through this traced factory.
export function createAIModel(options: { model: string; client?: Client; project: string; maxTokens: number }) {
  return new ChatOpenRouter(options.model, {
    temperature: 0, maxTokens: options.maxTokens, maxRetries: 0,
    provider: { max_price: { prompt: "0", completion: "0" } },
    callbacks: options.client ? [new LangChainTracer({ client: options.client, projectName: options.project })] : [],
    modelKwargs: { reasoning: { effort: "none" } },
  });
}
