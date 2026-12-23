import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

// Resolve Next's own loader: use its installed dependency without adding one.
export function loadEnvironment(root = repositoryRoot) {
  const mode = process.env.NODE_ENV ?? "development";
  if (!["development", "production", "test"].includes(mode)) throw new Error("NODE_ENV must be development, production or test.");
  Object.assign(process.env, { NODE_ENV: mode });
  const require = createRequire(import.meta.url);
  const nextRequire = createRequire(require.resolve("next/package.json"));
  const loader: unknown = nextRequire("@next/env");
  if (!loader || typeof loader !== "object" || !("loadEnvConfig" in loader) || typeof loader.loadEnvConfig !== "function") {
    throw new Error("The installed Next environment loader is unavailable.");
  }
  loader.loadEnvConfig(root, mode === "development");
}

export function requireCredentials(model: boolean) {
  const needed = model ? ["OPENROUTER_API_KEY", "LANGSMITH_API_KEY"] : ["LANGSMITH_API_KEY"];
  for (const key of needed) if (!process.env[key]?.trim()) throw new Error(`Set ${key} in ${repositoryRoot}.env.local.`);
  if (model && process.env.LANGSMITH_TRACING !== "true") throw new Error("Set LANGSMITH_TRACING=true in .env.local for model evaluations.");
}
