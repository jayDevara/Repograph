# Repograph

## Local development

Use `pnpm dev`. Before starting, set these nonblank values in `.env.local`:

```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
```

Startup fails if any is missing. No database password or Supabase service key is used.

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
- Activate the **Supabase integration** and copy the Clerk instance domain. In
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

Reference: [Clerk organization settings](https://clerk.com/docs/guides/organizations/configure)
and [Supabase's Clerk integration](https://supabase.com/docs/guides/auth/third-party/clerk).
