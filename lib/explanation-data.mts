import { z } from "zod";

export const semanticRoleSchema = z.enum(["service", "repository", "model", "util", "config", "component", "hook"]);
export const explanationSchema = z.object({
  explanation: z.string().trim().min(1).max(16000),
  role: semanticRoleSchema.nullable(),
}).strict();
export type Explanation = z.infer<typeof explanationSchema>;
export const explanationTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("file"), path: z.string().min(1).max(4096) }).strict(),
  z.object({ kind: z.literal("module"), id: z.string().min(1).max(4096) }).strict(),
]);
export type ExplanationTarget = z.infer<typeof explanationTargetSchema>;
export type ExplanationReply =
  | { ok: false; error: string }
  | { ok: true; value: Explanation | null; cacheHit: boolean; stale: string | null; tracing: string; model: string };

export const semanticCategories = [
  { id: "service", label: "Services" }, { id: "repository", label: "Repositories" },
  { id: "model", label: "Models" }, { id: "util", label: "Utilities" },
  { id: "config", label: "Configuration" }, { id: "component", label: "Components" },
  { id: "hook", label: "Hooks" },
];
