# Public release

Visitors can create an account or sign in with Google or GitHub without an invitation. New users get a Clerk organization and can submit a public JavaScript or TypeScript GitHub repository. Analyses show live progress, open their stored dependency map, and remain private to their organization.

Selecting a file or folder keeps the Structure and Explanation tabs. Explain and Explain again keep their existing source grounding, model, cache, links, and tracing. The repository chat, its endpoints, and its separate service are outside the release.

Explanation reads the current default-branch commit through GitHub’s public Git transport. It verifies file contents at the resolved commit and still reports stale or unavailable source. The hosted demo needs no GitHub token.

The release runs as one long-running Next.js Node process with production Clerk, Supabase, and Explanation credentials. A fresh production database needs only the core schema and Explanation cache. Existing data is preserved.

## Manual acceptance

1. Use Google and GitHub with fresh accounts to sign up, reach the dashboard without an invitation, sign out, and sign in again.
2. Analyze a known public repository. Watch progress, check coverage and five files' imports against the analyzed commit, then rerun it.
3. Select a file, open Explanation, follow a source link, and use Explain again. Try a folded folder as well.
4. Confirm the map has no chat tab and the second account cannot open the first account's analysis URL or see it in history.
