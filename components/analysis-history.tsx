"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { useAnalysisProgress, useAnalysisRealtime, useStaleAnalysis } from "@/components/analysis-realtime";
import type { ConnectionState } from "@/components/analysis-realtime";
import { analysisMapPath, analysisProgressPath, readProgressEvent, stageLabels } from "@/lib/analysis-progress.mts";
import type { AnalysisSummary } from "@/lib/analysis-progress.mts";
import { subscribePrivateBroadcast } from "@/lib/supabase/browser";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

function AnalysisRow({ analysis }: { analysis: AnalysisSummary }) {
  const { progress, unavailable, connection } = useAnalysisProgress(analysis);
  const router = useRouter();
  useEffect(() => {
    if (progress.stage === "failed" || unavailable) startTransition(() => router.refresh());
  }, [progress.stage, unavailable, router]);
  const stale = useStaleAnalysis(progress);
  const name = analysis.repositoryUrl.replace("https://github.com/", "");
  const created = new Date(analysis.createdAt);
  return (
    <tr>
      <td>
        <div className="repository-cell">
          <svg className="repository-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 3H20v19H6.5A2.5 2.5 0 0 1 4 19.5v-14A2.5 2.5 0 0 1 6.5 3Z" />
            <path d="M8 7h4M8 10h6" />
          </svg>
          <div className="repository-text">
            <Link className="repository-link" href={progress.stage === "completed" ? analysisMapPath(analysis.id, progress.runId) : analysisProgressPath(analysis.id, progress.runId)}><code>{name}</code></Link>
            {progress.stage === "failed" && <p className="analysis-row-message form-error">{progress.message}</p>}
            {stale && <p className="analysis-row-message muted">No stage update for at least 5 minutes. This run may have stopped.</p>}
            {connection === "disconnected" && <p className="analysis-row-message muted">Live updates disconnected.</p>}
            <time className="mobile-analysis-date" dateTime={analysis.createdAt}>{dateFormat.format(created)} · {timeFormat.format(created)} UTC</time>
          </div>
        </div>
      </td>
      <td className="state-column">
        <span className="analysis-state" data-state={progress.stage}>
          <span className="state-mark" aria-hidden="true">{progress.stage === "completed" ? "✓" : progress.stage === "failed" ? "×" : "·"}</span>
          {stale ? "Stale" : stageLabels[progress.stage]}
        </span>
        {stale && <span className="stale-stage muted">Last: {stageLabels[progress.stage]}</span>}
      </td>
      <td className="created-column"><time dateTime={analysis.createdAt}>{dateFormat.format(created)}<span className="analysis-time">{timeFormat.format(created)}</span></time></td>
    </tr>
  );
}

export function AnalysisHistory({ analyses, hasMore }: { analyses: AnalysisSummary[]; hasMore: boolean }) {
  const { client, organizationId } = useAnalysisRealtime();
  const router = useRouter();
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!client) return;
    return subscribePrivateBroadcast(client, `organization:${organizationId}:analyses`, "analysis-changed", {
      message(payload) {
        if (!readProgressEvent(payload)) { setConnection("disconnected"); return; }
        startTransition(() => router.refresh());
      },
      status(status) {
        if (status === "SUBSCRIBED") {
          setConnection("live");
          // Close the gap between the server-rendered list and the socket joining.
          startTransition(() => router.refresh());
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setConnection("disconnected");
      },
    });
  }, [client, organizationId, router, attempt]);

  return (
    <section className="analyses-section" aria-label="Analysis history">
      <div className="analyses-toolbar">
        <span className="analysis-count">{hasMore ? "Latest 50 analyses" : `${analyses.length} ${analyses.length === 1 ? "analysis" : "analyses"}`}</span>
        <span className="analyses-order">{client && connection === "live" ? "Live · Newest first" : connection === "disconnected" ? "Live updates disconnected" : "Connecting live updates…"}</span>
      </div>
      {connection === "disconnected" && <p className="live-error" role="status">The list may be out of date. <button type="button" onClick={() => { setConnection("connecting"); setAttempt((value) => value + 1); }}>Reconnect</button></p>}
      <table className="analyses-table">
        <caption className="visually-hidden">Repository analyses for this workspace, newest first</caption>
        <thead><tr><th scope="col">Repository</th><th scope="col" className="state-column">Stage</th><th scope="col" className="created-column">Created (UTC)</th></tr></thead>
        <tbody>{analyses.map((analysis) => <AnalysisRow key={`${analysis.id}:${analysis.runId}`} analysis={analysis} />)}</tbody>
      </table>
      {analyses.length === 0 && <div className="analyses-message"><h2>No analyses yet</h2><p className="muted">Paste a public repository URL above to start an analysis.</p><p className="empty-note muted">Analyses are shared with everyone in your organization.</p></div>}
    </section>
  );
}
