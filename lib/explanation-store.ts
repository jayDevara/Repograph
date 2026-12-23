import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { EXPLANATION_MODEL } from "./ai-client.mts";
import { explanationSchema, semanticRoleSchema } from "./explanation-data.mts";
import type { ExplanationContext } from "./explanation-context.mts";
import type { ExplanationStore } from "./explain.mts";
import { createServerSupabaseClient } from "./supabase/server";
import type { Database } from "./supabase/database.types";
import { env } from "./env";

export async function readExplanationRoles(analysisId: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("read_explanation_roles", { p_analysis_id: analysisId, p_model: EXPLANATION_MODEL });
  if (error) throw new Error(`Could not read explanation roles: ${error.message}`);
  return z.array(z.object({ file: z.string(), role: semanticRoleSchema })).parse(data);
}

export async function explanationStore(analysisId: string, runId: string, organizationId: string, context: ExplanationContext): Promise<ExplanationStore> {
  const reader = await createServerSupabaseClient();
  return {
    async read(key) {
      const { data, error } = await reader.from("explanation_cache").select("content, role")
        .eq("analysis_id", analysisId).eq("model", EXPLANATION_MODEL).eq("cache_key", key).maybeSingle();
      if (error) throw new Error(`Could not read explanation cache: ${error.message}`);
      return data ? explanationSchema.parse({ explanation: data.content, role: data.role }) : null;
    },
    async write(key, value) {
      const secret = process.env.SUPABASE_SECRET_KEY?.trim();
      if (!secret) throw new Error("Set SUPABASE_SECRET_KEY in .env.local to store explanations.");
      // Reads have already passed RLS. The write RPC independently fences the
      // organization and run so an in-flight model cannot write after a rerun.
      const writer = createClient<Database>(env.supabaseUrl, secret, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { error } = await writer.rpc("save_explanation", {
        p_analysis_id: analysisId, p_run_id: runId, p_organization_id: organizationId,
        p_model: EXPLANATION_MODEL, p_cache_key: key, p_target_kind: context.target.kind,
        p_target_path: context.target.kind === "file" ? context.target.path : context.target.id,
        p_content_hash: context.target.kind === "file" ? context.members[0].contentHash : context.contentHash,
        p_content: value.explanation, p_role: value.role,
      });
      if (error) throw new Error(`Could not store explanation: ${error.message}`);
    },
  };
}
