import "server-only";
import { isAnalysisId } from "@/lib/analysis-progress.mts";
import { decodeStoredAnalysisMap } from "@/lib/stored-analysis-data.mts";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function readStoredAnalysisMap(id: string) {
  const client = await createServerSupabaseClient();
  if (!isAnalysisId(id)) return null;
  const { data, error } = await client.rpc("read_analysis_map", { p_analysis_id: id });
  if (error) {
    console.error("Could not load stored analysis map:", error.code, error.message);
    throw new Error("Could not load the stored repository map.");
  }
  const analysis = decodeStoredAnalysisMap(data);
  if (analysis && analysis.id !== id.toLowerCase()) throw new Error("Stored map belongs to a different analysis.");
  return analysis;
}
