# Phase 11: Evals

**Date**: 2026-11-28
**Updated**: 2026-11-29
**Status**: Proposed

## Goal

Measure explanation path grounding, agreement with eligible convention roles,
and model judged usefulness separately. Path membership and role equality are
deterministic. Usefulness remains a model's opinion expressed as a number.

## Build

1. Scripts load the same environment rules as the web app.
2. A pure invented path checker evaluates every server result containing prose,
   including cache hits, and records feedback against its explanation root trace.
3. A frozen dataset hides eligible conventional roles, asks the existing classifier
   and compares its answer by exact equality.
4. The unchanged current prompt and an authentic previous prompt run as two
   experiments on identical frozen inputs, with path and usefulness scores.

The current production prompt, model messages, output schema, model settings and
content cache behaviour remain unchanged. Evaluator metadata travels outside
generator messages. Any later prompt or input improvement is a separate decision.

## Constraints

Reuse the parser, adapters, graph calculations and shared AI factory. No inferred
edges, framework branches in the parser, organization database reads by eval
commands, new database tables, polling, workers, score UI or automatic answer repair.

Use the existing pinned OpenRouter model and zero price ceiling. The judge uses
that model through a separate traced call; disclose possible self preference bias.
Every generation and judgment has its cache read inside its trace. Strict types
and validation apply at dataset and SDK boundaries.

Use Next's documented environment loading rules before configuration dependent
imports. Default an unset mode to development; respect explicit development,
production and test mode and existing shell values. Resolve the repository root
independently of the caller's directory. Validate only credentials a command needs.
A direct environment loader dependency requires the existing package approval.
No runner package or browser automation is added.

Model commands need the existing OpenRouter and LangSmith credentials with tracing
enabled. Traffic inspection needs only LangSmith; preparation needs no app secrets.
Use the configured endpoint/workspace and explicit app or experiment projects,
without inheriting the calculator demo's project overrides.

Retired prompt text belongs only to eval tooling. Freeze the current prompt's exact
text and hash before refactoring. A previous prompt needs provenance from an actual
earlier version. If it is unavailable, report `not_ready` before comparison calls.
Do not manufacture history, change production to create an older version or call
a reconstructed prompt authentic.

## Inputs and provenance

Use two frozen public datasets, one for roles and one for prompt comparison.
Acquire immutable public repository commits under the existing archive limits,
run the standalone parser, validate its complete result and verify source bytes
against content hashes. Execute no repository scripts or dependency installs.

Share the current context preparation and response validation with production.
Freeze the exact target, members, file identities, direct edges, classification
flag and source summaries sent to the model. Folder examples use folding over
the full repository graph. Offline replay has no live HEAD freshness gate.

Each example records its public repository, commit, adapter, preparation version,
input hash, task and stable identity. References and coverage tags remain outside
generator inputs. The dataset fingerprint covers ordered identities and input
bytes. Record prompt, model/settings, evaluator and rubric hashes, dependency
versions, source revision and dirty state with each experiment.

Keep source attribution with retained public examples. No secrets, sessions,
organization IDs or absolute workspace paths belong in dataset records. Frozen
eval data never supplies the application's map.

Publish idempotently by fingerprint and example identity. A partial publication
fails visibly and can resume missing examples without deletion. Resolve one remote
dataset version and materialize its examples once for both prompt experiments.

## Path checker contract

The allowed repository set is the exact file paths in the supplied context plus
the selected folder ID for a folder target. Root `.` is allowed only when supplied.
Other map files, guessed parents and raw source import strings do not expand it.

This set and the evaluator version are trace metadata, not new model input.
Separate evaluator metadata may identify actual external import spellings and
recovered HTTP routes from parser outcomes for supplied files. These exclusions
do not assert that a package, URL or route claim is truthful, and do not authorize
additional repository paths. Never exempt every scoped name or slash token.

The checker reads raw explanation text before rendering. It uses no model,
database, filesystem or network. Return classified spans with original offsets,
exact candidate spellings, distinct violations, occurrence counts and ambiguity.

Recognition rules:

1. Recognize file shaped tokens in prose and inline code. Bare file extensions
   covered by this phase are ts, tsx, mts, cts, js, jsx, mjs, cjs, json, md, css,
   scss, html, yaml, yml, toml, sql, txt, svg, png and lock; recognize `.env`
   and `.env.local` as dotfiles. Match extensions case insensitively for extraction,
   then compare full paths case sensitively. Other suspicious dotted code tokens
   are ambiguous rather than silently passed.
2. Slash or backslash paths, explicit relative paths, drive paths and directory
   references are candidates even without an extension. Preserve the whole unknown
   prefix. Exact external spellings and known route patterns take precedence over
   this rule. Ordinary unquoted `and/or` is a prose exception; quoted `and/or` is
   a directory candidate. An unknown leading slash span without a file extension
   is ambiguous between a route and a directory.
3. Strip surrounding markdown/quotation delimiters and sentence punctuation.
   Preserve balanced parentheses and brackets inside paths. Strip only these
   location suffixes: `:12`, `:12:3`, `#L12`, `#L12-L20`, generalized to
   positive line/column integers. Do not infer any file from a suffix match.
4. Paths with spaces require quotation or inline code; unquoted multiword path
   spans are ambiguous. Preserve Unicode exactly. Never normalize case, Unicode,
   separators, dot segments, aliases, basenames or extensions.
5. Recognize HTTP(S) URLs as non repository references. A drive prefix followed by
   a backslash is not a URL. Scan markdown link labels independently of their URL.

These literal cases are mandatory terminal fixtures. Default metadata below:
allowed set `P = {src/client.ts}`, external set `E = {next/server, @scope/pkg}`,
route set `H = {/api/users}`. Every fixture also asserts original span offsets.

| Explanation text | Extracted repository candidates | Result |
|---|---|---|
| ``Uses src/client.ts.`` | `src/client.ts` | pass |
| ``Uses **src/client.ts**.`` | `src/client.ts` | pass |
| ``Calls src/client.ts:12:3.`` | `src/client.ts` | pass |
| ``Reads src/client.ts#L12-L20.`` | `src/client.ts` | pass |
| ``Uses src/missing.ts.`` | `src/missing.ts` | fail |
| ``Uses extra/src/client.ts.`` | `extra/src/client.ts` | fail |
| ``Uses ./client.ts and client.ts.`` | `./client.ts`, `client.ts` | fail |
| ``Uses src/ and src/helpers.`` | `src/`, `src/helpers` | fail |
| ``Uses src/../src/client.ts.`` | `src/../src/client.ts` | fail |
| ``Uses SRC/client.ts and src/client.TS.`` | `SRC/client.ts`, `src/client.TS` | fail |
| ``Uses src\client.ts.`` | `src\client.ts` | fail |
| ``Uses C:\repo\client.ts.`` | `C:\repo\client.ts` | fail |
| ``Imports next/server and @scope/pkg.`` | none; two external references | pass, zero repository references |
| ``Imports @/lib/client.ts.`` | `@/lib/client.ts` | fail |
| ``Handles /api/users.`` | none; one known route | pass, zero repository references |
| ``Handles /api/unknown.`` | none; one ambiguous span | ambiguous |
| ``See https://example.com/docs.`` | none; one URL | pass, zero repository references |
| ``It reads and/or writes.`` | none | pass, zero repository references |
| ``Uses `and/or`.`` | `and/or` | fail |
| ``A small helper.`` | none | pass, zero repository references |
| ``Uses `process.env`.`` | none; unsupported dotted token | ambiguous |
| ``Uses src/my file.ts.`` | none; unquoted multiword span | ambiguous |

Additional fixture sets: with the named complete path added to P, require pass for
`app/(shop)/[id]/page.tsx`, `src/café.ts` and quoted `src/my file.ts`. Without
that addition require fail for the same quoted complete paths. Root `.` passes
only when explicitly added; recognize it as a standalone inline code token, not
sentence punctuation. Empty prose and malformed responses are invalid output,
not the zero reference case.

Scoring precedence: checker failure has no score; otherwise any definite violation
is `fail=0`, even alongside ambiguity. With no violation, ambiguity has no score.
An unambiguous valid answer is `pass=1`, including zero reference answers, which
are explicitly flagged. A failed spelling means a disallowed reference, not proof
that the underlying file does not exist. This metric does not establish that
claims about valid paths or their relationships are correct.

## Live delivery and reporting

Keep the production cache lookup inside its explanation root trace. Check generated
prose and server cached prose before returning. Keep existing freshness checks and
fenced writes. A stale response containing cached prose is checked against its
analysed context; a stale response without prose has no path score. Merely returning
to a browser retained answer produces no new server run.

Record the allowed set, exclusion evidence, evaluator version, counts and local
result on that root. Submit code feedback to the same root, not its model child.
Keep experiment roots and children in their actual experiment context.

Feedback may add at most **2,000 ms** after the existing trace delivery path.
That single deadline includes project identity resolution, submission and delivery
confirmation. Make one submission attempt, with no automatic retries. Cancel
outstanding evaluation HTTP work at expiry; start no detached retry or later job.
A timeout means recording is unconfirmed, even if the service later accepts it.

Preserve a valid answer when the checker or telemetry fails, but show evaluation
unavailable or recording unconfirmed in the existing diagnostic area and log it.
A checker failure has no passing feedback. A locally computed score remains a
local result when remote recording fails; never report it as confirmed feedback.
When app tracing is disabled or unconfigured, still compute locally and visibly
mark recording unavailable; explanation requests continue to work.

Report generated fresh answers, fresh cache hits and stale cache hits separately.
For each group: prose results V, scored results S, passes K, violations, ambiguous
and checker errors; show `coverage=S/V` and `pass_rate=K/S`. Zero denominators
are unavailable, not 100%. Count zero reference answers within passes separately.
Show recording confirmation counts independently of local scores. Also report
requests with no prose and generation errors outside these prose denominators.

A traffic inspection command reads at most the latest 100 application explanation
roots within seven days and states that scope. Old runs without sufficient
provenance remain unevaluable. A control appends a definitely absent path to a
copy and must detect one additional distinct violation. It does not alter real
answers or their feedback.

## Role dataset and scoring

Eligibility is exact membership of the conventional label in the classifier's
output enum. Currently the intersection is component, hook, service and model.
Utility and configuration do not equal util and config. Exclude structural and
generic roles. Do not change the classifier vocabulary to grow the dataset.

Hide the target's conventional label in every model facing structured field and
enable classification in the frozen copy of its normal context. Keep natural
filename and source clues and conventional neighbour labels. Keep the expected
role only in reference outputs. Do not mutate the validated parser result, use
stored AI labels, or substitute a special classification prompt.

Use the current combined explanation and classification response contract.
For planned examples N, let C be completed provider responses, including invalid
outputs, and K exact role matches. Report completion `C/N`, valid output rate,
accuracy `K/C`, per role correct/completed and a confusion table with an invalid
output bucket. Null/forbidden roles and malformed model outputs are wrong predictions.
Transport failures are missing responses, never wrong-role predictions. With C=0,
accuracy is unavailable. Report all missing identities and never call a partial
run complete.

This measures agreement with convention on an operational holdout. It does not
establish accuracy on ambiguous files convention could not classify, a statistical
upper bound, or absence from model pretraining.

## Frozen pilot and run budget

The initial pilot targets **32 role examples**, eight per eligible role, and
**24 explanation contexts**, twelve files and twelve actual folded folders.
Require more than one public repository overall, deduplicate identical source
content and report per role repository concentration. These counts define a pilot,
not statistical confidence or release thresholds.

Explanation tags cover isolated, outgoing only, incoming only, both directions,
colliding basenames, aliases/re exports, CommonJS and outside folder importers.
Tags may overlap. Freeze selection and ordering before seeing model answers.
If counts or required coverage cannot be met, stop preparation with actual counts
and exclusions; never pad, silently shrink or call the pilot ready.

Before calls, emit the manifest hash, exact counts, distribution, dataset version,
prompt hashes, planned cache replays and maximum remaining model calls.
Generation uses the existing 4,096 output token cap; judge calls cap output at
512 tokens. Concurrency is one and automatic model retries are zero. The shared
pinned model and zero price ceiling apply throughout.

With R role examples, P explanation contexts and A calibration anchors, uncached
maximum calls are `R + 4P + A`: R role generations, 2P explanation generations,
2P judgments and A calibration judgments. The pilot has A=6, so its ceiling is
**134 calls**. A failure does not trigger an unbudgeted retry or model fallback.

## Judge calibration and prompt experiments

Before the main prompt comparison, prepare six human reviewed anchors from frozen
real contexts: useful, generic and specific but unsupported answers for both a
file and a folder. Anchor prose may be written by a human; source facts and labels
must have independent human review. Keep anchors and labels outside scored inputs.

A versioned rubric returns `specific_enough` and a short reason. A file answer
needs a source supported responsibility and a concrete neighbour relationship
when neighbours exist. A folder answer needs the group responsibility and outside
dependencies when present. Do not penalize genuinely isolated selections.

Run the judge on the anchors with labels hidden. Publish decisions, human labels
and disagreements. Any disagreement leaves the judge uncalibrated and stops the
main prompt comparison until the rubric/anchors receive human review. Never relabel
an anchor or tune against scored examples just to obtain agreement. Agreement on
six anchors is only a calibration check, not proof of objective judging.

Run current and authentic previous prompts as separate experiments on the same
materialized dataset version, with identical inputs, model/settings and response
validation. The judge sees one candidate and its facts, without prompt text,
version identity, expected role or rival output. Record deterministic path scores
and subjective usefulness scores independently.

Per experiment report planned rows, provider completion, valid outputs, path
coverage, judge coverage, scores and every missing/error identity. Usefulness is
positive judgments divided by valid judgments, with judgment coverage reported
over valid explanations. Invalid judge output is an evaluator failure, not a
negative usefulness judgment. Partial metrics stay labelled partial.

Compare both prompts on the same paired example identities with valid required
results in both experiments, state the paired count and show excluded identities.
If any planned row lacks a required result, no full dataset winner or complete
comparison is claimed. Do not drop hard examples, average missing scores as zero
or blend model errors with transport and telemetry failures.

## Cache and command completion

Generation cache keys include task, exact input, prompt hash and model/settings.
Judge keys additionally include candidate bytes and rubric hash. Each lookup is
inside a new trace. Cache only validated results, not failures. Replays are labelled
and do not count as independent samples. Evaluation code versions do not invalidate
production answers when generator inputs and behaviour have not changed.

Provide preparation, publication, traffic inspection, role evaluation and prompt
comparison commands, plus deterministic terminal checks. Await every experiment row
and required feedback confirmation before claiming complete. Interrupted or failed
runs report completed and missing identities locally and exit unsuccessfully.
A measured wrong answer is a result, not an infrastructure failure. Preserve
previous datasets, experiments and reports; a rerun creates a new experiment.

Commands that consume a prepared manifest accept an explicit manifest or use the
single prepared manifest in the default data directory when none is supplied.
If none exists, tell the user to prepare one. If several exist, require an explicit
choice rather than selecting by age. Print the selected manifest before validation.
This convenience never prepares data, publishes it or bypasses calibration and
historical prompt requirements automatically.

## Build order

1. Verify the existing terminal baseline, environment bootstrap and unchanged
   generator input/output contract. Archive current text and locate the real prior
   prompt. Do not claim historical comparison readiness without it.
2. Implement the pure checker against the literal fixtures, then connect one
   generated result and one cache hit to root metadata and feedback, including
   the deadline, failures and reporting groups.
3. Prepare and validate the pilot, freeze and publish its complete manifest, then
   report the exact call budget. All offline inputs stay outside app storage.
4. Run the role experiment and judge calibration. Once prior prompt provenance and
   calibration are ready, run the two explanation experiments and paired reports.
5. Finish terminal assertions, types, lint and build. Leave browser/dashboard
   acceptance to you. Installing packages or executing evals is not part of
   approving this documentation revision.

## Verification and your acceptance check

Terminal assertions cover every literal extraction case and span, score precedence,
role eligibility and label hiding, unchanged production messages, frozen input
parity, cache replay traces, separate cache keys, feedback root/project identity,
deadline cancellation, telemetry failure, empty denominators, judge/provider
errors and partial publication/experiments. No real outbound request is allowed
in mocked checks. Use the existing assertion style without a new test runner.

Your manual browser and dashboard checks:

1. Explain a file, then Explain again. Both roots have path evidence and feedback;
   the second has no model child and zero model tokens. Navigating away and back
   keeps the answer without creating a server run.
2. Explain a folded folder and inspect its actual supplied members and outside
   neighbours. A stale cached answer is checked; a response with no prose is not
   shown as a pass.
3. Inspect a role example: the reference role is absent from generator input,
   allowed by the classifier, and counted in its declared role denominator.
4. Inspect the six anchors and judge reasons. Disagreement is visible and blocks
   a trusted main comparison until reviewed.
5. Inspect both prompt experiments: identical dataset/input identities, authentic
   prompt provenance, code path scores and separately labelled model judgments.
   Reports expose completion, coverage, paired counts and excluded examples.
6. Verify controlled feedback timeout/failure leaves the answer usable and makes
   recording failure visible. The absent path control catches the inserted token.

The phase is complete only after real terminal experiments and required checks
have inspectable results and your manual acceptance is ready. No accuracy target,
automatic prompt promotion, code quality rating or scheduled evaluation is added.

Architecture observations and decision background: [rationale](phase-11/rationale.md).
