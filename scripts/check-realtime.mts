import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("Set the public Supabase settings in .env.local.");
// Deliberately anonymous: this verifies that a bare browser client cannot join a private analysis.
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
try {
  await new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error("Realtime connection check timed out.")), 15_000);
    client.channel(`analysis:${randomUUID()}`, { config: { private: true } }).subscribe((status, error) => {
      if (status === "SUBSCRIBED") { clearTimeout(deadline); reject(new Error("An anonymous client subscribed to a private analysis channel.")); }
      if (status === "CHANNEL_ERROR") {
        clearTimeout(deadline);
        if (/permission|authoriz|private/i.test(error?.message ?? "")) resolve();
        else reject(new Error(`Unexpected Realtime error: ${error?.message ?? "unknown"}`));
      }
      if (status === "TIMED_OUT") { clearTimeout(deadline); reject(new Error("Realtime channel join timed out.")); }
    });
  });
  console.log("Realtime socket reachable; anonymous subscription to a private analysis was rejected.");
} finally { await client.removeAllChannels(); }
