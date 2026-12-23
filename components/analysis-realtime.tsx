"use client";

import { useAuth } from "@clerk/nextjs";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { reconcileAnalysisProgress } from "@/app/actions/analysis-progress";
import { isStale, isUnfinished, isWorkingStage, readProgressEvent, staleAfterMs } from "@/lib/analysis-progress.mts";
import type { AnalysisProgress } from "@/lib/analysis-progress.mts";
import { createAuthenticatedBrowserClient, subscribePrivateBroadcast } from "@/lib/supabase/browser";

type Client = ReturnType<typeof createAuthenticatedBrowserClient>;
const RealtimeContext = createContext<{ client: Client | null; organizationId: string } | null>(null);
export type ConnectionState = "connecting" | "live" | "disconnected";

export function AnalysisRealtimeProvider({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const { getToken, isLoaded, isSignedIn, orgId } = useAuth();
  const client = useMemo(() => typeof window !== "undefined" && isLoaded && isSignedIn && orgId === organizationId
    // A cached 60-second JWT can expire before Realtime's next heartbeat.
    ? createAuthenticatedBrowserClient(() => getToken({ skipCache: true })) : null, [getToken, isLoaded, isSignedIn, orgId, organizationId]);
  const value = useMemo(() => ({ client, organizationId }), [client, organizationId]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useAnalysisRealtime() {
  const value = useContext(RealtimeContext);
  if (!value) throw new Error("Analysis realtime requires its authenticated provider.");
  return value;
}

export function useAnalysisProgress(initial: AnalysisProgress) {
  const { client } = useAnalysisRealtime();
  const [progress, setProgress] = useState(initial);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [attempt, setAttempt] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!client) return;
    let active = true;
    let revision = 0;
    async function reconcile() {
      const version = revision;
      try {
        const snapshot = await reconcileAnalysisProgress(initial.id);
        // An event received while this read was in flight is newer than its snapshot.
        if (active && version === revision) {
          setUnavailable(snapshot === null);
          if (snapshot) setProgress(snapshot);
        }
      } catch { if (active) setConnection("disconnected"); }
    }
    const unsubscribe = subscribePrivateBroadcast(client, `analysis:${initial.id}`, "progress", {
      message(payload) {
        const next = readProgressEvent(payload);
        if (!active) return;
        if (!next) { setConnection("disconnected"); return; }
        revision++;
        setProgress((current) => ({ ...current, ...next, updatedAt: new Date().toISOString(),
          ...(next.stage === "queued" ? { commitSha: null, failedStage: null } : {
            failedStage: next.stage === "failed" && isWorkingStage(current.stage) ? current.stage : current.failedStage,
          }),
        }));
        if (next.stage === "queued" || !isUnfinished(next.stage)) void reconcile();
      }, status(status) {
        if (!active) return;
        if (status === "SUBSCRIBED") { setConnection("live"); void reconcile(); }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnection("disconnected");
          // A deleted row also removes permission to join its private channel.
          void reconcile();
        }
      },
    });
    return () => { active = false; unsubscribe(); };
  }, [client, initial.id, attempt]);
  return { progress, unavailable, connection: client ? connection : "connecting", reconnect: () => {
    setConnection("connecting");
    setAttempt((value) => value + 1);
  } };
}

export function useStaleAnalysis(progress: AnalysisProgress) {
  const [clock, setClock] = useState(progress.checkedAt);
  useEffect(() => {
    if (!isUnfinished(progress.stage)) return;
    const deadline = Date.parse(progress.updatedAt) + staleAfterMs;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, deadline - Date.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [progress.stage, progress.updatedAt]);
  return isStale(progress, Math.max(clock, progress.checkedAt));
}
