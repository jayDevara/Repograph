"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { analysisProgressPath, isAnalysisId } from "@/lib/analysis-progress.mts";

export function RepositoryForm({ initialUrl = "" }: { initialUrl?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/analyses", { method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", body: JSON.stringify({ repositoryUrl: input.current?.value.trim() }), signal: controller.signal });
      if (response.redirected) throw new Error("Your session changed. Reload the page and sign in before starting an analysis.");
      let body: unknown;
      try { body = await response.json(); }
      catch { throw new Error("Could not read the server response. Reload the page and try again."); }
      if (!response.ok) {
        throw new Error(body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error : "Could not start the analysis. Try again.");
      }
      if (!body || typeof body !== "object" || !("analysisId" in body) || typeof body.analysisId !== "string" || !isAnalysisId(body.analysisId) ||
        !("runId" in body) || typeof body.runId !== "string" || !isAnalysisId(body.runId)) {
        throw new Error("The server returned an invalid analysis response.");
      }
      if (!controller.signal.aborted) router.push(analysisProgressPath(body.analysisId, body.runId));
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Could not start the analysis. Try again.");
        input.current?.focus();
      }
    } finally {
      if (!controller.signal.aborted) { request.current = null; setPending(false); }
    }
  }

  return (
    <form className="repository-form" onSubmit={submit} aria-busy={pending}>
      <label htmlFor="repository-url">Public GitHub repository</label>
      <div className="repository-form-fields">
        <input ref={input} id="repository-url" name="repositoryUrl" type="url" required defaultValue={initialUrl} placeholder="https://github.com/owner/repository"
          autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} aria-describedby={error ? "repository-url-error repository-url-help" : "repository-url-help"} />
        <button className="primary-button" type="submit" disabled={pending}>{pending ? "Starting analysis…" : "Analyse repository"}</button>
      </div>
      <p id="repository-url-help" className="muted">Shared with your organization. Existing results open directly. Failed attempts can be submitted again.</p>
      {error && <p id="repository-url-error" className="form-error" role="alert">{error}</p>}
    </form>
  );
}
