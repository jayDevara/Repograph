"use server";

import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { explanationTargetSchema } from "@/lib/explanation-data.mts";
import type { ExplanationReply } from "@/lib/explanation-data.mts";
import { readStoredAnalysisMap } from "@/lib/stored-analysis";
import { explanationContext } from "@/lib/explanation-context.mts";
import { repositorySources } from "@/lib/explanation-github.mts";
import { explanationStore } from "@/lib/explanation-store";
import { explain } from "@/lib/explain.mts";
import { pathEvidence } from "@/lib/explanation-evaluation.mts";

const requestSchema = z.object({ analysisId: z.uuid(), runId: z.uuid(), target: explanationTargetSchema }).strict();

export async function explainSelection(input: unknown): Promise<ExplanationReply> {
  const { orgId } = await auth.protect();
  if (!orgId) return { ok: false, error: "Select an organization before using Explain." };
  const request = requestSchema.safeParse(input);
  if (!request.success) return { ok: false, error: "Invalid explanation selection. Reload the map." };
  try {
    const { analysisId, runId, target } = request.data;
    const analysis = await readStoredAnalysisMap(analysisId);
    if (!analysis?.ready || analysis.runId !== runId) return { ok: false, error: "This analysis changed or is unavailable. Reload the map." };
    const context = explanationContext(analysis.result, target);
    const result = await explain(context, await explanationStore(analysisId, runId, orgId, context),
      repositorySources(analysis.repositoryUrl, analysis.commitSha, context), pathEvidence(analysis.result, context));
    return { ok: true, ...result };
  } catch (error) {
    let message = error instanceof Error ? error.message : "Could not explain this selection.";
    for (const secret of [process.env.OPENROUTER_API_KEY, process.env.LANGSMITH_API_KEY, process.env.SUPABASE_SECRET_KEY]) {
      if (secret) message = message.replaceAll(secret, "[redacted]");
    }
    console.error("Explain failed:", message);
    return { ok: false, error: message };
  }
}
