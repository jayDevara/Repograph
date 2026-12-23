"use client";

import { useActionState, useId } from "react";
import { rerunAnalysis } from "@/app/actions/rerun-analysis";

export function RerunAnalysis({ analysisId, runId }: { analysisId: string; runId: string }) {
  const [state, action, pending] = useActionState(rerunAnalysis, { error: "" });
  const descriptionId = useId();
  return <form action={action} className="analysis-rerun" aria-busy={pending}>
    <input type="hidden" name="analysisId" value={analysisId} />
    <input type="hidden" name="runId" value={runId} />
    <button type="submit" disabled={pending} aria-describedby={descriptionId}>{pending ? "Starting rerun…" : "Rerun analysis"}</button>
    <p id={descriptionId} className="muted">Fetch the latest public commit. The previous stored graph is replaced only after success.</p>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
  </form>;
}
