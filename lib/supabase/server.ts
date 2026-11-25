import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

export async function createServerSupabaseClient() {
  const { orgId, getToken } = await auth.protect();
  if (!orgId) throw new Error("A Supabase request requires an active organization.");
  return createClient(env.supabaseUrl, env.supabasePublishableKey, {
    // Use the ordinary Clerk session JWT, including its active organization claim.
    // Never create a Supabase Auth session or use a separate JWT template.
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error("No Clerk session token is available.");
      return token;
    },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
