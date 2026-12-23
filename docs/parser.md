# Standalone parser

Run with Node 22.18 or newer and the project's installed dependencies. No web
server, environment variables, database, or network connection is needed.

```sh
pnpm parse /path/to/repository
pnpm parse /path/to/repository --output /path/to/result.json
pnpm parse --read /path/to/result.json
pnpm check:parser
pnpm check:commonjs
```

`parseRepository(directory)` in [parser/index.mts](../parser/index.mts) returns
`Promise<ParseResult>`. The version 1 contract is in
[parser/types.mts](../parser/types.mts). The JSON writer and reader in
[parser/data.mts](../parser/data.mts) validate its shape, file accounting,
resolved imports, edge endpoints, duplicate edges, and fan counts. Consumers
should use `readParseResult` instead of asserting a type on `JSON.parse`.
Invalid data and unreadable input directories make the command exit nonzero.
Unresolved imports remain data, with source location, specifier, and reason.

## Files and folders

All `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, and `.cjs` files are
eligible, including declarations, tests, configuration files and unreferenced
leaves. Selection retains whole directory trees; there is no size, file-count,
or line-count cutoff. Hidden directories and directories named `node_modules`,
`dist`, `build`, `out`, or `coverage` are excluded. This rule has no framework
knowledge. Other file types are recorded as unsupported.

The inventory counts ordinary files and symbolic-link entries across the entire
supplied directory, including excluded trees. Excluded contents are never read.
Links are counted once as skipped and never traversed, including directory links.
An unreadable directory aborts because its file count cannot be known. A source
file that cannot be read or parsed is individually skipped with the error.
`found = parsed + skipped`; every skipped entry has a path, reason, and detail in
`skippedFiles`. The terminal groups skips by reason; the JSON preserves them all.

Every node's `path` is relative to the canonical repository root and uses `/`.
The generic adapter's `module` is the immediate parent directory, including its
full relative path, or `.` at the root. It never collapses to the top-level
folder. Each node has a SHA-256 hash of its original bytes and a physical line
count (empty file: zero; trailing newline: no additional empty line).

The adapter interface supplies module grouping, file roles and exact routes.
Detection checks declared package dependencies in fixed order: Next.js, NestJS,
React, Express, then generic. Framework syntax and path conventions live in `adapters/`;
the parser core contains no framework checks. All adapters keep immediate-parent
module grouping. Browser-safe category names and rail order live separately
in `adapters/taxonomy.mts`.

Every parsed file has exactly one role in `roles`. Unmatched files keep their
TypeScript/JavaScript role. React recognises JSX components and `useX` hook names;
generic repositories keep language roles and no routes. Older generic snapshots
without these arrays are read as language roles and an empty route table.

Next.js handles root or `src/` App and Pages directories within declared Next.js
packages. Pages emit GET patterns; App route handlers emit only directly
recoverable exported HTTP functions, including local export aliases. Dynamic
segments retain their bracket notation. Route groups and parallel slots are
removed from URL patterns; private and intercepted paths emit nothing.
Layouts, API endpoints and files with server-action directives have distinct roles.
Pages API methods and external handler re-exports remain absent. A literal
`basePath` in a static ESM config is included. Wrapped, mutable, CommonJS or
otherwise unrecoverable config, custom page extensions and i18n suppress routes.

NestJS roles follow filename suffixes. Controller and HTTP method decorators must
be imported from `@nestjs/common`; aliases and namespace imports are supported.
Literal paths, literal path arrays and simple controller `{path: ...}` options
are assembled together. A single literal global prefix is included. Dynamic
prefixes, exclusions, RouterModule mounting and global versioning suppress routes;
host/version-constrained controllers and methods, inherited controllers and
nonliteral paths emit nothing. A skipped unreadable or invalid source suppresses
framework routes because it could hide routing configuration. No automatic HTTP
methods, runtime expressions or missing patterns are guessed.

`pnpm check:adapters` exercises these contracts with temporary source repositories.

Express assigns roles from the closest recognised ancestor directory: routes or
routers, controllers, services, models, middleware, config and utils. Singular
and plural spellings are accepted, including nested folders. Unknown paths keep
their language role. Express always returns an empty route table, including for
apparently literal route calls; runtime router mounting is never approximated.

## Imports and edges

The TypeScript syntax parser reads import declarations, re-exports and literal
dynamic imports, including strings without template substitutions. Type-only
imports and `import("...")` type expressions also count. Nonliteral dynamic
imports are unresolved with `non-literal-dynamic-import`. CommonJS `require()`
calls with one literal argument use the same resolver with require conditions.
Their kind is `import`, so mixed import/require references to the same target
share one edge while every occurrence counts in coverage. Nonliteral calls are
unresolved with `non-literal-require`. Locally bound names and member calls such
as `loader.require()` are not treated as CommonJS globals. TypeScript
`import = require()` remains explicitly unsupported.

Newly parsed files carry `commonJsExports`: names explicitly assigned through
`exports.name`, `module.exports.name`, literal bracket keys, or a literal object
assigned to `module.exports`. The name `default` represents the module's exported
value itself. Computed names, spreads and properties hidden behind runtime
values are omitted. This is a syntax inventory of assignments, not an evaluation
of the module's final runtime value. Older snapshots omit this field and remain
readable; absent means export names were not collected.

TypeScript resolves modules using the nearest `tsconfig.json` or `jsconfig.json`
within the repository, including inherited options, aliases, index files,
extension substitution and package exports. Import/require conditions come from
the compiler, including NodeNext file formats and type-only resolution overrides;
each import records its resolution mode. Without a config, it uses generic
bundler resolution. Config `include`/`exclude` controls neither the structural
inventory nor file selection. Configuration errors remain in the result.

Every import occurrence has one outcome: `resolved`, `external`, `excluded`, or
`unresolved`. Dependencies and Node built-ins are external. A declared external
package does not need to be installed; that case explicitly records that no local
target resolved. Missing `workspace:`, `file:`, or `link:` dependency targets are
unresolved. URL imports are recorded without fetching. Exact asset paths,
including path aliases, can be recorded as excluded, but never become edges.
Framework-specific virtual imports such as this project's `server-only` remain
unresolved when the compiler cannot resolve them.

Only compiler-resolved imports to successfully parsed files become edges.
Edges are unique by `(source, target, kind)`; repeated import occurrences stay
in coverage. Fan-in and fan-out count distinct neighbouring files across all
kinds, so importing and re-exporting the same file doesn't double the fan count.
These calculations are pure functions over paths and edges.

The standalone parser reads the whole supplied directory without a file-count
cutoff. The pipeline rejects archives over its extraction limits before parsing.
Snapshots from the removed limited-extraction mode are explicitly rejected;
ordinary snapshots written during that period remain readable.

## Terminal checks

`pnpm check:parser` uses temporary directories and Node assertions, with no test
runner or browser. It checks aliases and inherited configuration, barrels,
dynamic imports, exclusions, external files, duplicate edges, fan counts,
content hashes, all supported extensions, and a 205-file fixture in 27 folders.
Renaming a target produces exactly one named unresolved import. JSON round trips
are validated, and corrupt output and configuration errors stay visible.

The phase's real-repository checks use `pnpm parse .` and a fresh public Zod
clone. In a clone without dependencies or generated files, missing workspace
exports and generated targets are reported rather than substituted with likely
source files. The parser itself only takes a local path and never clones.
