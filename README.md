# Repograph

Explore an unfamiliar JavaScript or TypeScript codebase as an interactive dependency map. Paste a public GitHub repository URL, then open a folder or select a file to see what it imports, what imports it, and how changes might ripple through the graph.

**[Try the live demo](https://repograph-79cm.onrender.com)** · Sign in with Google or GitHub.

## What you can explore

- **Dependencies.** Expand folders and select files to highlight incoming and outgoing imports.
- **Impact and entry points.** Follow dependency chains, inspect a file’s blast radius, and browse detected routes. Route links point to the analyzed commit.
- **Coverage.** See which files were skipped and which imports couldn’t be resolved.
- **Explanations.** Get an AI explanation of a selected file or folder based on its source and direct dependencies.

Repograph builds the graph from parsed source at a specific Git commit. AI generates explanations from that graph. Saved analyses belong to your workspace, and **Rerun analysis** refreshes a map from the latest commit.

## Run locally

Use Node.js 24 and pnpm 11.1.3.

1. Clone the repository and run `pnpm install --frozen-lockfile`.
2. Create a Clerk development application. Enable Google and GitHub, require organization membership, and enable automatic creation of the first organization.
3. Create a Supabase project, apply the [database migrations](supabase/migrations) in filename order, and connect the Clerk instance through [Supabase Third-Party Auth](https://supabase.com/docs/guides/auth/third-party/clerk).
4. Copy [`.env.example`](.env.example) to `.env.local` and fill in the Clerk and Supabase values. Add `OPENROUTER_API_KEY` for Explanation and `LANGSMITH_API_KEY` if you want tracing.
5. Run `pnpm dev` and open [localhost:3000](http://localhost:3000).

The parser also runs standalone against a local checkout with `pnpm parse <directory>`.

## Project docs

Repograph uses Next.js and React Flow for the app, ts-morph for parsing, Clerk for sign-in, and Supabase for workspace data and live progress.

- [Parser and coverage](docs/parser.md)
- [Dependency map and traversal](docs/map.md)
- [Analysis pipeline](docs/pipeline.md)
- [AI explanations and tracing](docs/explain.md)
- [Hosting and deployment](docs/deployment.md)
