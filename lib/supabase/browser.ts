"use client";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { RealtimeChannel } from "@supabase/supabase-js";

export function createAuthenticatedBrowserClient(getToken: () => Promise<string | null>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase browser configuration is missing.");
  return createClient<Database>(url, key, {
    // Clerk owns the session cookie and refreshes its ordinary session JWT.
    // Realtime calls this callback on connection and heartbeat; no database polling is needed.
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error("A Clerk session is required for live progress.");
      return token;
    },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { worker: typeof Worker !== "undefined" },
  });
}

type BrowserClient = ReturnType<typeof createAuthenticatedBrowserClient>;
const removals = new WeakMap<BrowserClient, Map<string, Promise<unknown>>>();

export function subscribePrivateBroadcast(client: BrowserClient, topic: string, event: string, handlers: {
  message: (payload: unknown) => void;
  status: (status: string) => void;
}) {
  let active = true;
  let channel: RealtimeChannel | undefined;
  let pending = removals.get(client);
  if (!pending) { pending = new Map(); removals.set(client, pending); }
  const pendingRemovals = pending;
  // A topic is reused by the SDK. Wait for its previous leave before joining again,
  // including React Strict Mode's setup/cleanup/setup cycle.
  void Promise.resolve(pending.get(topic)).then(() => {
    if (!active) return;
    channel = client.channel(topic, { config: { private: true } })
      .on("broadcast", { event }, (message: { payload: unknown }) => { if (active) handlers.message(message.payload); })
      .subscribe((status) => { if (active) handlers.status(status); });
  }).catch(() => { if (active) handlers.status("CHANNEL_ERROR"); });
  return () => {
    active = false;
    if (channel) {
      const previous = channel;
      const removal = client.removeChannel(previous).then(
        (status) => { if (status !== "ok") previous.teardown(); },
        () => previous.teardown(),
      );
      pendingRemovals.set(topic, removal);
      const clear = () => { if (pendingRemovals.get(topic) === removal) pendingRemovals.delete(topic); };
      void removal.then(clear, clear);
    }
  };
}
