# Repository pipeline

The dashboard form submits to the pipeline and opens `/analyses/<id>` for live
progress. Once the graph storage transaction completes, the live completed stage
replaces the progress page with `/analyses/<id>/map`. Joining/rejoining reconciliation
also handles a missed completion event. Opening an already-completed progress URL,
including submitting an existing repository, redirects to that same map; completed
dashboard rows link there directly. Unfinished runs keep their progress page.
Failed first attempts are deleted; the current tab retains a received error,
and old links show an unavailable page. The map reads its real stored graph and commit, and links back to the dashboard.
Its collapsible coverage banner keeps import-resolution percentage
and skipped/unresolved counts visible; details are documented in `docs/map.md`.

## Deliberate reruns

**Rerun analysis** is available on the completed map (including an empty map),
and on stale progress pages. Failed attempts use the submission form to retry.
It fetches the latest public HEAD and runs the same pipeline against the same
analysis ID and project when a saved snapshot remains. Pasting a URL opens an
existing active/completed analysis, or starts a fresh attempt after failure.
A rerun opens live progress and automatically
returns to the map after successful storage.

The Server Action verifies Clerk authentication, reads the selected analysis under
RLS and takes its repository URL from storage. The service-only `rerun_analysis`
function locks that analysis and checks the organization and expected run ID.
Duplicate/stale form submissions reuse the current run; an unfinished run is
replaceable only after five minutes without an update. Fresh active runs cannot
be restarted. Every reservation gets a new `run_id`; stage updates, failures and
completion require that ID. A resumed old worker cannot overwrite its replacement,
and a late failure cannot overwrite a committed success.

Starting a rerun clears its stage/error/current-commit fields, retaining the previous
files, edges, parser metadata and `stored_commit_sha`. The progress page describes
the current run; the old snapshot is not displayed as its result. Successful storage
replaces the graph, derived rows, metadata and stored commit in one transaction.
Database storage errors roll back the replacement, preserving the previous snapshot.
The service-only `fail_analysis` function checks the organization and run under a
row lock. A completed run or replacement generation is never deleted, including
when a client timeout missed a committed result. A failed first attempt cascades
to all analysis-owned rows and removes its project only when unreferenced.
Failed reruns retain their previous graph and terminal state, hidden by the
security-invoker `analysis_history` view. Reservation and cleanup share a
repository advisory lock, preventing project deletion from racing a fresh retry.
The same private progress trigger publishes the new queued stage; no new channel,
browser write grant or polling loop is added. The action invalidates prefetched
progress/map pages before redirecting.
Progress pages and history rows also reset their local state when their run ID
changes, so a previously completed page cannot redirect a fresh run prematurely.
Progress and map navigation include `?run=<run ID>` to separate each run's browser
cache entry. The database still selects the same analysis ID under RLS; the query
parameter is a cache identity, not authorization or a request to rerun. Both pages
read it and redirect older/missing run identities to the current one, ensuring
Next's cache varies on that parameter. This avoids
reusing a completed redirect or an older map during a deliberate rerun.

`pnpm check:reruns` checks writer generation fencing and reservation responses.
`supabase/checks/phase-07-reruns.sql` uses rollback-only fixtures to check completed,
failed, active and stale reruns, duplicate submissions, snapshot preservation and
replacement, organization isolation, execution grants and minimal queued broadcasts.

`POST /api/analyses` accepts `{ "repositoryUrl": "https://github.com/owner/repo" }`.
It requires a Clerk session with an active organization. The organization is taken
from that verified session; an organization supplied in JSON has no effect.
The response is `{ "analysisId": "…", "runId": "…", "created": true }` with HTTP 202 for a new run.
Retrying a retained failed analysis returns `created: false` and HTTP 202; the
writer's separate `started` flag schedules exactly one fresh run. Existing
completed or active analyses return HTTP 200 without restarting them.

The server captures the organization before scheduling the work with Next's
`after`. The isolated writer uses `SUPABASE_SECRET_KEY` from `.env.local`; reads
continue to use the authenticated Clerk client and existing database policies.
The secret is never returned to a browser or passed to GitHub.

Stages are `queued`, `fetching`, `selecting`, `parsing`, `storing`, then `completed`
or `failed`. A caught failure publishes its stage and reason before cleanup. Stage changes update
`updated_at`; a killed process can still leave an unfinished row. The dashboard
and progress page mark unfinished runs stale after five minutes without a stage
update. A local timer changes that label without reading the database.

The realtime migration declares `analysis:<uuid>` and
`organization:<Clerk organization ID>:analyses` in SELECT policies on
`realtime.messages` before creating the publisher trigger on `public.analyses`.
Supabase has no separate channel-pattern registry; these policies are the declaration
and authorization of both patterns. Analysis subscription relies on the existing
analysis row policy; list notifications require the matching organization JWT claim.
No authenticated broadcast write policy is added. Both channels are private.

The analysis trigger publishes only stage and message (`realtime.send` adds its own
transport event ID). Inserts, removal and failed/visible transitions also publish
`analysis-changed` on the existing organization topic, so open dashboards refresh
their rows and counts. No row contents or parser metadata are
broadcast. The browser uses one authenticated Supabase client per organization;
Clerk provides a fresh ordinary session token at socket connection and heartbeat.
Subscriptions are removed when leaving the page or changing organizations.

Initial reads, join/reconnect reconciliation and terminal-state reconciliation
happen in server code through the Clerk-scoped client. Joining a channel is followed
by one read to close the navigation/subscription gap; a snapshot cannot overwrite an
event received while that read was in flight. Dashboard discovery refreshes only on
subscription and analysis-change events. There is no database polling. A disconnected
channel is visibly marked, with a reconnect button on the progress page and list.

GitHub requests are anonymous. HEAD is resolved once to a 40-character commit SHA;
the archive is downloaded by that SHA, which is retained on the analysis. No repo
commands, dependency installs or repository scripts run. The entire repository is
passed to the standalone parser, including nested applications. Phase 8 selects
the first matching framework adapter and stores its roles and exact routes with
the graph. The `framework_adapters` migration replaces the fenced completion
function to write the existing `file_roles` and `routes` tables atomically;
file cascades remove the previous run's rows. The snapshot RPC reads those tables
under the same existing RLS policies, without a separate browser query or polling.
Historical generic snapshots remain readable and gain conventions on a rerun.
`supabase/checks/phase-08.sql` checks round-tripping, organization isolation,
failed-storage rollback and removal of stale routes with rollback-only fixtures.

Downloads stop at 100 MiB. Extraction rejects more than 50,000 entries or 500 MiB,
unsafe paths, unsupported entry types and paths Windows cannot represent faithfully.
Symlinks are not materialized or followed; each is retained as a skipped path in
coverage. Failures reject the run rather than presenting a truncated graph. Temporary
archives and source files are removed after the run.

Saved snapshots from the removed limited-extraction mode require a rerun. They
remain stored but cannot be opened as complete maps. Ordinary completed runs
open their maps directly. No database schema change or data deletion is needed.

The storage function writes files, exact parser edges and the completed state in
one transaction. File metadata includes paths, modules, language, line counts,
content hashes and fan counts. `parse_metadata` retains the version, adapter,
coverage, every import outcome, skipped path and configuration diagnostic. Source
contents are not stored. Roles, routes and AI output are not generated.

The pipeline migration removes only analyses marked `is_seed` and adds uniqueness
on `(organization_id, project_id)`. Reserving the project and analysis happens in
one database function, including concurrent submissions. Both writer functions are
security invoker functions executable only by `service_role`. No browser write
grants or read policies are widened. The seed script now inserts organizations only.

For a trusted local administrator, the same pipeline can run without a browser:

```sh
pnpm analyse https://github.com/vercel/swr --organization org_...
```

This CLI loads `.env.local` and deliberately requires the target organization ID;
it uses the privileged local writer. It is not a public API and must not be shipped
with credentials. A failed run exits nonzero after guarded finalization.

## Failure cleanup and interrupted processes

`pnpm cleanup:failures --organization org_...` previews at most 50 failures and
eligible abandoned workspaces. Add `--apply` to finalize them. Every operation
rechecks the current run and successful snapshot; duplicate cleanup is harmless.
No cross-organization cleanup or browser delete grant is added.

Workspaces now live under the dedicated `repograph-runs` temporary root and carry
an atomic owner marker with process, host, organization, run and stage. Ordinary
exit removes the workspace. A failed DB finalization leaves an explicitly
released marker for retry. Before a new reservation, and in the cleanup command,
recovery handles only released owners or confirmed dead local processes. Active
owners, unknown markers and symbolic links are retained. Older unmarked temporary
directories cannot be automatically attributed and are not removed by this code.

`pnpm check:cleanup` runs rollback-only database assertions. Before applying the
migration, use `--with-migration` to test its DDL and fixtures together without
committing either. `pnpm check:workspaces` checks filesystem ownership, liveness,
release, retry, duplicate removal and junction handling. `pnpm check:pipeline`
also checks recovery after failed database finalization.

Run `pnpm check:pipeline` for local archive and lifecycle checks. Run
`supabase/checks/phase-07.sql` as postgres after migration for rollback-only checks
of deduplication, atomic storage, endpoint integrity, function permissions and RLS.
Types, lint and build are terminal checks; browser acceptance stays manual.

`pnpm check:progress` checks event validation and stale-run boundaries.
`pnpm check:realtime` verifies socket connectivity and anonymous channel rejection.
After the realtime migration, `supabase/checks/phase-07-realtime.sql` uses rollback-only
fixtures to verify actual trigger payloads, both JWT claim formats, own/foreign/missing
organization permissions and denial of client broadcasts through Supabase's native
authorization function. A realtime socket must have connected to the project so the
service has created its current message partition; a missing broadcast fails the check.
