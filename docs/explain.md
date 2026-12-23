# Explanations

Explain runs only when clicked, for one file or one folded folder. Unidentified
files receive one of the seven semantic roles on that same request. Convention
roles and route tables remain parser output. AI roles are marked in the pane and
retained across reloads while the file hash and model still match.

The shared model factory uses OpenRouter's `nvidia/nemotron-3.5-lightning:free`.
Requests enforce a zero price ceiling and have no model fallback. Availability
depends on the free endpoint. Re-pinning changes that model's cache keys.

`OPENROUTER_API_KEY` in the server environment supplies the model credential.
`LANGSMITH_API_KEY` enables tracing;
`LANGSMITH_ENDPOINT` chooses the existing regional endpoint. The application
traces to the `repograph` project, separately from the calculator demo.
`LANGSMITH_TRACING=false` disables it. Missing tracing configuration is visible
in the explanation pane; a tracing delivery failure does not discard an answer.

Cache lookup happens inside `repograph.explain`. A hit records a root run with
zero token usage and no model child. A miss includes the model child and validates
the response before storage. Cache identity includes the exact model, prompt,
selected contents, folded membership, all direct neighbours' content hashes,
roles and parser edges. All cache reads use Clerk-authenticated Supabase clients
and organization RLS. The write RPC rejects superseded analysis runs.

Context includes all real direct imports and importers, their export names and
first 50 lines, plus the selected file's full source or all folded members' full
sources. No model tools or graph traversal exist. Source reads are verified
against the parser's SHA-256 hashes at the immutable analysed commit. Files over
2 MiB or context over 350,000 characters produce a visible failure; neighbours
are never silently dropped.

Each Explain click reads HEAD from GitHub's public Git ref advertisement and checks each selected member's raw content
hash. Changed contents or any moved HEAD produces a stale notice and a rerun
control, without generating new prose against the old graph. Existing prose
remains visible. GitHub errors are surfaced instead of assuming freshness.
Previously fetched answers stay in the pane across selections and failed retries.
An explicit Explain again still reaches the traced server cache.

The pane renders inline code, bold and bullets as React elements. Known file
and folded-folder paths select and reveal their map targets. Other markdown is
reduced to text; HTML is never interpreted.

Terminal verification: `pnpm check:explain`, `pnpm check:explanation-render`,
`pnpm check:explain-db`, TypeScript, lint and the production build. Database
checks roll back their fixtures. Browser acceptance remains manual.
