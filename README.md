# Repograph

Sign in, paste a public JavaScript or TypeScript GitHub repository URL, and
explore its parsed imports, routes, and coverage. Select a file or folder in the
map to open its Structure and Explanation tabs.

[Try the live demo](https://repograph-79cm.onrender.com).

See [deployment](docs/deployment.md) for public Google and GitHub sign-up,
production environment variables, and the release check.

The standalone repository parser runs with `pnpm parse <directory>`. See
[parser usage and data contract](docs/parser.md) for JSON output and terminal checks.

Phase 8 adds Next.js, NestJS and React adapters, framework-specific rail categories
and an exact route table with source links pinned to the analysed commit.
Apply `supabase/migrations/20261128093823_framework_adapters.sql`, then rerun
existing analyses to populate roles and routes. `pnpm check:adapters` checks the
standalone extraction; `supabase/checks/phase-08.sql` checks database storage.

## First agent quickstart

This standalone Deep Agents calculator demo uses OpenRouter and LangSmith EU.
Run it from this directory with Node 24:

```powershell
corepack pnpm agent
corepack pnpm agent "What is 144 divided by 12?"
```

Set `OPENROUTER_API_KEY` and `LANGSMITH_API_KEY` in the existing `.env.local`.
The command selects `LANGSMITH_ENDPOINT=https://eu.api.smith.langchain.com`,
`LANGSMITH_PROJECT=my-first-agent`, and enables tracing. A key with access to
multiple workspaces also needs `LANGSMITH_WORKSPACE_ID` for the intended workspace.
Never commit keys. No OpenAI, Anthropic or Tavily key is needed.

The model is `nvidia/nemotron-3.5-lightning:free`, a named free model with tool
calling and no paid fallback. Free endpoints can be rate limited or unavailable.
The default question calls the calculator twice and answers `410`. The command
prints each calculation, whether the response came from cache, and its trace link.
Repeating the same question records a new trace with no model call; responses are
cached locally under `.cache/first-agent/`. This is a demo cache, not app storage.
Arithmetic uses JavaScript numbers, not exact decimal or financial arithmetic.
Provider or tracing failures exit unsuccessfully instead of reporting success.
New traces may take a moment to become readable. Verification retries only 404
responses, up to six attempts, and still fails if the trace stays unavailable.
Run `node scripts/check-first-agent.mts` for the trace visibility regression check.

The six current open source LangChain skills are installed globally for Codex.
The requested JavaScript skill name does not exist upstream; its retired TypeScript
equivalent redirects to `langchain-build-agent`, which this demo follows.
See [the demo spec](docs/specs/first-agent.md) and
[the official quickstart](https://docs.langchain.com/oss/javascript/deepagents/quickstart).

## Local development

Use Node.js 24 and the pnpm version in `package.json`. Copy `.env.example` to
`.env.local`, fill in your values, then run `pnpm dev`. Core services need:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
```

Startup validates the sign-in and public Supabase settings. The backend pipeline
also requires `SUPABASE_SECRET_KEY`; it is confined to its privileged writer.
See [pipeline usage and storage](docs/pipeline.md) for the dashboard form, private
realtime progress page, stale-run display and trusted local CLI.
Completed analyses automatically open their repository map, which loads that analysis's
stored files, import edges and commit. See [explorer data and interactions](docs/map.md).
Use **Rerun analysis** on a completed map or stale progress page to fetch
the latest commit while keeping the same analysis ID.

## Phase 1 service configuration

In the Clerk Dashboard for this application's instance:

- Organizations: enable **Membership required** (disable Personal Accounts) and
  **Create first organization automatically**. Keep the default admin/member roles.
  Clerk then creates and activates the first organization during authentication,
  including social sign-in. Existing users who have no active organization can
  select one using the built-in organization list.
- Account Portal / redirects: point sign-in to this app's `/sign-in`, sign-up to
  `/sign-up`, and the home and post-authentication URLs to `/`. Use the actual app
  origin, for example `http://localhost:3000` during development. This also keeps
  invitations sent from Clerk's built-in organization management on this app.
- Configure Clerk's **Supabase third-party auth** integration and copy its instance domain. In
  Supabase, go to **Authentication > Sign In / Providers > Third-party Auth**, add
  Clerk, and supply that domain. This makes Supabase accept ordinary Clerk session
  tokens with the `authenticated` role. Do not create a legacy Supabase JWT template.

The app uses Clerk's prebuilt sign-in/up components. Methods are configured in
Clerk; all enabled methods finish at `/`. The workspace's invitation form sends
member invitations with an explicit redirect to the requesting app's `/sign-in`.

The workspace renders its current organization directly from the verified session
claim on the server. It does not fetch the organization from Clerk. Organization
switching navigates back to `/` to render the new session's organization.

The server-only Supabase factory uses the Clerk token callback for every request.
It requires an active organization and throws when there is no token; it never
falls back to an anonymous request. There is no Supabase Auth session, refresh
middleware, table, or database query in phase 1. Future policies read the organization
from the session JWT (`o.id` for v2 tokens; `org_id` for older tokens).

Theme is stored as `repograph-theme` in local storage and applied to the root
`data-theme` attribute before paint. System mode follows OS changes. Explicit light
and dark choices override the OS preference.

## Checks

Run `pnpm exec tsc --noEmit`, `pnpm lint`, and `pnpm build`.
The browser acceptance check in [p1.md](docs/specs/p1.md) is manual.

## Repository map

Open a completed analysis from the dashboard for the three-column map: a category
rail, a flexible React Flow canvas, and a detail pane. Small screens scroll horizontally
to keep the columns in place. It uses the existing light, dark and system themes.

The map uses that analysis's stored parser output under Clerk and Supabase RLS.
The preview route and checked-in parser output have been removed. Folder nodes open into file
rows in a scrollable list bounded to eight rows. Above/below summaries collect
connections to files scrolled out of view. Selection highlights direct imports,
and node height carries fan-in. The detail pane starts with a repository summary;
selecting a file or folder fills its Structure view. The chosen tab persists,
and pane paths select and reveal files on the map.
Hover and keyboard focus highlight matching paths in both directions.

Run `pnpm check:map` for folding, layout, endpoint and state-transition checks.
See [map data and interaction rules](docs/map.md) for storage and keyboard use.

Phase 10 adds Explain for one file or folded folder at a time, using the existing
OpenRouter key and a pinned free model. Answers stay visible across selections;
unknown files receive a semantic role on Explain. Cache hits are traced without
a model call. Changed repository content or commits show a rerun control.
LangSmith application traces are in `repograph`. See [explanations](docs/explain.md)
for configuration, cache behavior and terminal checks.

Phase 6 adds local Blast radius and Dependency chain walks (two levels by
default), category dimming with panel match counts, and an initially collapsed
Insights panel. Run `pnpm check:insights` for graph arithmetic and iterative
cycle checks. Both scripts parse a temporary source repository instead of loading
a checked-in parser result. Browser acceptance stays manual on a completed analysis's map.

`app/globals.css` contains the Tailwind entry and theme mapping. Ordinary app
styles live in `app/interface.css` and use Next's native CSS path; this prevents
Tailwind's development compiler cache from serving stale interface rules.

## Phase 2 dashboard and database

The dashboard reads the latest 50 analyses through the server-only, typed Supabase
client. It selects named columns and joins each analysis to its project. There is
no organization filter, shared cache, or polling. Clerk refreshes server rendering
when the active organization changes. Database errors show a load failure, never
the empty state.

The first migration is
[workspace.sql](supabase/migrations/20261125195025_workspace.sql). It creates the
eight data tables plus the approved `organizations` parent, which stores Clerk IDs.
All nine tables have RLS and an authenticated SELECT policy reading `o.id` (v2)
or `org_id` (legacy). Anonymous access and authenticated writes are revoked.
Each data table references its organization with `ON DELETE CASCADE`; deleting
the database organization row removes its data. Composite foreign keys keep
projects, analyses, files and their dependent rows in the same organization.
The database parent is not a replacement for Clerk membership or session storage.

The follow-up [default row security migration](supabase/migrations/20261125195622_default_row_security.sql)
tracks the automatic RLS trigger and makes a failure abort table creation. It
verifies ordinary creation, `CREATE TABLE AS`, `SELECT INTO`, and unreadability
without a policy, removing its probes in the same transaction. This follows
[Supabase's event trigger pattern](https://supabase.com/docs/guides/database/postgres/event-triggers).

Phase 7 supersedes the original dashboard fixtures. Real runs now supply the
rows. For a fresh database, apply all migrations in order. The first analysis
automatically registers its Clerk organization in Supabase. [seed.sql](supabase/seed.sql)
is for the original development fixtures. The original
[phase 02 acceptance check](docs/specs/phase-02.md) describes historical fixture states;
current progress and realtime behavior are documented in [pipeline.md](docs/pipeline.md).

[phase-02.sql](supabase/checks/phase-02.sql) is a terminal/database check to run as
the database administrator. It fails on missing RLS, policies, unsafe grants or
organization cascades. Rollback-only fixtures exercise unfiltered reads across
all nine tables for both token formats, another team, no organization and an empty
team; it also rejects cross-team references and checks cascading deletion without
removing the other team's rows. Nothing from the check is persisted. It does not
replace the manual browser check.

Reference: [Clerk organization settings](https://clerk.com/docs/guides/organizations/configure)
and [Supabase's Clerk integration](https://supabase.com/docs/guides/auth/third-party/clerk).
