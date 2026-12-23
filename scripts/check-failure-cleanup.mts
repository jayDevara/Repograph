import { readFile, readdir } from "node:fs/promises";

const token = process.env.SUPABASE_ACCESS_TOKEN;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!token || !url) throw new Error("Set SUPABASE_ACCESS_TOKEN and NEXT_PUBLIC_SUPABASE_URL in .env.local.");
const mode = process.argv[2];
if (mode && mode !== "--with-migration") throw new Error("Usage: check:cleanup [--with-migration]");
let query = await readFile(new URL("../supabase/checks/failure-cleanup.sql", import.meta.url), "utf8");
if (mode === "--with-migration") {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const name = (await readdir(directory)).find((name) => name.endsWith("_failed_analysis_cleanup.sql"));
  if (!name) throw new Error("Failure cleanup migration is missing.");
  const migration = await readFile(new URL(name, directory), "utf8");
  const body = migration.replace(/^\s*begin;/i, "").replace(/commit;\s*$/i, "");
  query = `begin;\n${body}\n${query.replace(/^([\s\S]*?)begin;/i, "")}`;
}
const ref = new URL(url).hostname.split(".")[0];
const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query }), signal: AbortSignal.timeout(60_000),
});
if (!response.ok) throw new Error(`Database cleanup check failed (${response.status}): ${await response.text()}`);
console.log(JSON.stringify(await response.json()));
