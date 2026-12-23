# Explanation evaluations

## Role policy experiment

`pnpm eval:roles-candidate` compares the unchanged baseline with the general policy
in `eval/prompts/role-policy.txt`. It freezes 32 additional content-distinct targets
(eight per eligible role) before generation, using the existing snapshots and
additional public repositories. Acquisition runs the parser only, never repository
scripts or dependency installation. The original manifest, labels and scoring stay
unchanged. The policy and exact combined prompt are archived by hash.

`pnpm eval:roles-prepare` only freezes the current candidate and validation data.
It makes no model call or LangSmith write. This is usable while generation quota
is exhausted. The next validation revision lives in `eval/role-trial-v2-data` and
excludes target contents from both original development and the retired first
holdout (64 prior targets); each of its four eligible roles still requires eight.

The baseline explicitly uses the original Nemotron Lightning route. The candidate
now uses the catalog-verified zero-price Nemotron 3 Ultra route through the same
shared factory, with the same generation settings. The actual model is part of
cache identity and experiment provenance. The untouched holdout is reserved to
one prompt/model pair; changing either after seeing its answers requires new data.

The existing 32 targets are development data. At least 30 correct answers with no
missing or invalid answers permits one run on the frozen holdout. Both sets must
reach 30/32 (93.75%) to meet the numerical role target. The final report records all
mismatches, path outcomes, cache replays, feedback confirmation and LangSmith links.
Prompt changes produce different generation cache keys. Feedback errors still make
recording partial and the command exit unsuccessfully, even when local role metrics
meet the target. No model fallback, automatic retries or synthetic labels are used.

This measures agreement with convention labels, with known development-context
overlap disclosed. It is not a general accuracy or hallucination-free guarantee.
The experiment does not automatically promote its prompt. See the
[role accuracy spec](specs/role-accuracy.md) for promotion conditions.

The first completed candidate measured 28/32 (87.5%), compared with the unchanged
baseline's 12/32 (37.5%). Its exact prompt is archived; production was not promoted.
A second policy regressed and exhausted the OpenRouter daily
free-model quota, so it is a partial result. Both complete prompt texts and trial
reports are retained. A subsequent eight-case development screen
matched 5/8 on Lightning and 8/8 on Ultra with the same revised general policy.
Ultra then matched 32/32 on full development (eight screened cache replays).
The first holdout returned 14 valid answers with 10 matches and four definite
misses before the replacement account hit its daily quota; 18 remain missing.
That candidate cannot reach the required 30/32 even if every missing answer
matches. Its failed result remains retained, and production was not promoted.

The four mismatches were use-prefixed Storybook filenames. The adapter's naming
rule labels them hook before checking JSX, but the candidate policy had preferred
component for JSX stories. The next general policy corrects that precedence
without changing parser code or references, and requires fresh validation data.
The inspected first holdout is retired from validation, never silently relabelled
or re-scored as unseen. The requested 93% target has not been achieved on both
required sets. See `eval/reports/role-accuracy-status.json` for current readiness.
An explicit daily account-quota error now stops further generation attempts and
preserves missing identities in the partial report. No fallback or retry is added.

The corrected policy and second validation set are prepared locally. The set has
32 targets, eight per role, no target-content overlap with any of the 64 prior
targets, and no target-content overlap with their supplied neighbour contexts.
It has not been evaluated. Once model quota is available, resume with
`pnpm eval:roles-candidate`; up to 64 fresh generations are needed for the changed
prompt across development and validation. The standard 50/day free allowance may
require resuming across daily resets. Successful generations are cached inside
traces; no missing or failed result is counted as a pass.

## Existing evaluation commands

Run the prepared dataset with the matching `pnpm` scripts:

```powershell
pnpm eval:roles
pnpm eval:calibrate
pnpm eval:compare
pnpm eval:traffic
```

Publication, roles, calibration and comparison use the single prepared
`eval/data/manifest-<fingerprint>.json` when no filename is given, and print the
chosen path. With no prepared manifest, run `pnpm eval:prepare`. With several,
pass the one you want explicitly, for example
`pnpm eval:roles eval/data/manifest-<fingerprint>.json`. No command automatically
prepares or publishes data. Calibration and comparison still require the reviewed
anchors and authentic historical prompt described below; missing inputs fail
before any model call. Traffic takes no arguments and includes its fake-path
control automatically.

You can also run with the existing Node installation and explicit filenames:

```powershell
node scripts/eval.mts prepare
node scripts/eval.mts publish eval/data/manifest-<fingerprint>.json
node scripts/eval.mts roles eval/data/manifest-<fingerprint>.json
node scripts/eval.mts calibrate eval/data/manifest-<fingerprint>.json
node scripts/eval.mts compare eval/data/manifest-<fingerprint>.json
node scripts/eval.mts traffic
```

The bootstrap resolves this repository from its own module location before loading
Next's installed environment loader. An unset NODE_ENV means development. Explicit
development, production and test modes and shell values are respected. Preparation
needs no secrets. Publication and traffic need LANGSMITH_API_KEY; model commands
also need OPENROUTER_API_KEY and LANGSMITH_TRACING=true. LANGSMITH_ENDPOINT and
LANGSMITH_WORKSPACE_ID select the configured service/workspace. All projects are
explicit; the calculator project's overrides are never loaded.

The four public repositories are downloaded anonymously under the pipeline's
archive limits. Their snapshots retain immutable commit identities, complete
validated parser results, hash-verified source bytes and source license attribution.
No repository scripts or dependency installs run. Preparation reuses existing
snapshots; pass a new output directory to acquire another corpus version. It freezes
32 eligible role examples and 24 explanation contexts before any model answers.
The concentration of each role and required coverage tags are printed. These are
pilot examples, including convention-labelled test files, not a representative
sample of all code. Identical target source content is deduplicated within each
dataset. None of these files supplies application maps or organization storage.

Publication uses dataset fingerprints and deterministic example IDs. A failed
publication remains partial and a rerun resumes missing rows without deleting
anything. Experiments resolve the remote latest version once and materialize it
once; both prompts receive that same ordered input list. Input bytes are checked
against the frozen manifest and shared preparation code before publication/runs.

`eval/prompts/current.txt` is the exact working-tree baseline, with its hash and
origin in current.json. No authentic previous prompt exists in this checkout's
recorded history. Comparison is `not_ready` until previous.txt and previous.json
provide authentic earlier text and `{revision, file, sha256}` pointing to a real
ancestor git version containing that text. Archiving today's prompt does not
create historical provenance.

Calibration also remains `not_ready` until six human-reviewed anchors exist at
`eval/data/anchors.json` (beside the manifest when using another directory). Each
anchor needs these fields:

```text
exampleId, inputHash, kind (file or module),
category (useful, generic or unsupported), candidate (raw prose),
specific_enough (human boolean),
review: { reviewer, reviewedAt (ISO timestamp),
          independentFacts: true, independentLabels: true }
```

Use all three categories for a file and an actual folded folder from the frozen
explanation dataset. A human must independently review facts and labels; no
placeholder reviewer or inferred review is accepted. The judge sees only one
candidate and its facts. Disagreement or invalid judgments stop comparison pending
human review. Six agreeing anchors do not prove general judge validity. The judge
uses the generator's pinned model and may prefer its own style.

The uncached pilot ceiling is 134 calls: 32 role generations, 48 explanation
generations, 48 judgments and six calibration judgments. Generations cap output
at 4096 tokens; judgments at 512. Concurrency is one; no automatic model retries
or fallback are used. The shared zero-price model factory is unchanged.

Generation and judge caches live only under `.cache/evals`. Cache reads occur
inside new traces, including replays. Validated results alone are cached. Keys
separate tasks, exact input, prompt/model settings and candidate/rubric bytes.
Replays are labelled and are not independent samples. App cache keys, generator
messages, response validation, freshness checks and fenced writes are preserved.

Live explanation roots record literal path evidence and local results for generated,
fresh cached and stale cached prose. The checker never expands the supplied path
set using other map files, unresolved imports or guessed parents. Exact external
import spellings and recovered routes are exclusions, not truth claims. No prose
means no score. Browser-retained answers make no new server request. Feedback gets
one attempt with a shared two-second deadline for project lookup, POST and GET
confirmation. Expiry aborts outstanding HTTP work and leaves recording unconfirmed.
A usable answer remains usable; the existing diagnostic text exposes checker or
recording failures. No score UI is added.

Reports are retained under `eval/reports`, including failed preparations/publication
and readiness errors. Every experiment creates a new project and records provenance,
completed and missing identities, model/provider failures and feedback confirmation.
Role accuracy is exact matches/completed responses; malformed outputs are wrong,
transport failures are missing. Usefulness is positive/valid judgments with separate
coverage, and invalid judge output is an evaluator error. Missing required rows make
comparison partial. Empty denominators are null, never 100%. Traffic reports cover
at most the latest 100 application explanation roots in seven days; older roots
without evidence stay unevaluable. Its absent-path control checks copies only.

Terminal checks: `node scripts/check-paths.mts`, `node scripts/check-evals.mts`,
`node scripts/check-explain.mts`, types, lint and build. Mocked checks reject any
unmocked outbound request. Browser/dashboard acceptance remains manual.
