# Deploy Repograph

## Clerk

Create a production instance for the HTTPS domain you will use. Complete the
Clerk DNS setup and set the app's sign-in, sign-up, and home URLs to `/sign-in`,
`/sign-up`, and `/` on that domain. Use the **Open** access mode so visitors can
sign up without an invitation.
[Production setup](https://clerk.com/docs/guides/development/deployment/production) · [Access mode](https://clerk.com/docs/guides/secure/restricting-access)

In the production instance's SSO connections, add Google and GitHub **for all
users**, with sign-up and sign-in enabled. Register provider OAuth applications
with the callback URLs shown by Clerk and enter their credentials in Clerk.
Publish the Google OAuth app for external users. For GitHub, choose the OAuth
App option and use Clerk's authorization callback URL.
[Google setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google) · [GitHub setup](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/github)

Under Organizations, require membership and enable automatic first-organization
creation. A new visitor can then start in their own workspace.
[Organization settings](https://clerk.com/docs/guides/organizations/configure)

## Supabase

Use a fresh production project. Apply the SQL files in `supabase/migrations/`
in filename order, ending at `20261128150000_explanation_cache.sql`. Leave out
the development seed. Each real organization's first analysis creates its row.

Connect the production Clerk instance using Supabase third-party auth. Use the
same production Clerk domain in Supabase and verify that its session tokens have
`role: authenticated`. Run the rollback-only SQL checks for workspace isolation,
Realtime, and the Explanation cache against the production schema before opening
access. The checks live in `supabase/checks/phase-02.sql`,
`supabase/checks/phase-07-realtime.sql`, and `supabase/checks/phase-10.sql`.
[Clerk third-party auth](https://supabase.com/docs/guides/auth/third-party/clerk)

## Node host

Use Node.js 24, pnpm 11.1.3, and a single long-running Next.js process with a
writable temp directory. Repository analysis continues after the HTTP response
using Next.js `after()`. Preserve the public host and HTTPS scheme through the
reverse proxy and give the process time to drain active analyses on shutdown.
[Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

Enter the variables from [`.env.example`](../.env.example) in the host settings
before build and start. Set `APP_ORIGIN` to the exact HTTPS origin, with no
trailing slash. Use the production Clerk keys and the production Supabase URL,
publishable key, and server secret key. Set `OPENROUTER_API_KEY` and
`LANGSMITH_API_KEY` for Explanation and tracing. Set `LANGSMITH_ENDPOINT` if
your workspace uses a regional endpoint.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Run the [manual acceptance check](specs/release.md#manual-acceptance) on the
hosted URL before sharing it. Explanation uses the existing free OpenRouter
model. Run the Explanation check against the configured provider before release.
