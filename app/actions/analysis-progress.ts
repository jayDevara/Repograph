"use server";

import { readAnalysisProgress } from "@/lib/analyses";

// Reconcile once after joining/rejoining, and on completion. This is not a polling endpoint.
export async function reconcileAnalysisProgress(id: string) {
  const progress = await readAnalysisProgress(id);
  return progress;
}
