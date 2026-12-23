import { readFile } from "node:fs/promises";

const token = process.env.SUPABASE_ACCESS_TOKEN;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!token || !url) throw new Error("Set SUPABASE_ACCESS_TOKEN and NEXT_PUBLIC_SUPABASE_URL in .env.local.");
const mode = process.argv[2];
if (mode && mode !== "--with-migration" && mode !== "--apply") throw new Error("Usage: check:explain-db [--with-migration | --apply]");
const checks = await readFile(new URL("../supabase/checks/phase-10.sql", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261128150000_explanation_cache.sql", import.meta.url), "utf8");
const body = migration.replace(/^\s*begin;/i, "").replace(/commit;\s*$/i, "");
const history = mode === "--apply" ? `insert into supabase_migrations.schema_migrations(version, name, statements)
  values ('20261128150000', 'explanation_cache', array['${body.replaceAll("'", "''")}']);` : "";
const query = `begin;\n${mode ? body : ""}\n${checks}\n${history}\n${mode === "--apply" ? "commit" : "rollback"};`;
const ref = new URL(url).hostname.split(".")[0];
const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query }), signal: AbortSignal.timeout(60000),
});
if (!response.ok) throw new Error(`Explanation database check failed (${response.status}): ${await response.text()}`);
await response.json();
console.log(mode === "--apply" ? "Explanation migration applied and recorded; database checks passed, fixtures rolled back."
  : "Explanation database checks passed: RLS, role allowlist, convention protection, run fencing, model pins and content invalidation. Fixtures rolled back.");
