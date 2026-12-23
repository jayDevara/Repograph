# Phase 11: Rationale and architecture notes

**Observed**: 2026-11-28
**Revision**: 2026-11-29

Supporting background for the [Phase 11 contract](../phase-11.md). These notes
describe the inspected working tree, not verified deployed behaviour. The phase
contract takes precedence over earlier implementation proposals.

## Context

The working tree contains parsing, adapters, stored maps, graph calculations,
organization access, realtime progress, and explanations through Phase 10. Git
history only records Phase 1. Later acceptance and deployed migrations cannot be
established from that history. Preserve the current work and establish its terminal
baseline before implementation; do not reset or commit unrelated work.

The project decision record is stored alongside the phase specs even though the
instructions refer to another location. Secondary assistant instructions also
retain an older product name. Those are documentation drift, not evidence of a
different application or authorization to rewrite the project configuration.

The written architecture mentions the OpenAI SDK. The current implementation uses
LangChain's OpenRouter integration through one model factory, with an explicitly
named dated free route, temperature zero, and a zero price ceiling. This phase
uses that implementation. Provider availability is not established by this plan.

### Architecture audit relevant to this phase

| Area | Current behaviour | Implication for evals |
|---|---|---|
| Repository acquisition | Anonymous GitHub HEAD resolution, archive pinned to a commit, bounded extraction, no repository execution | Prepare public dataset inputs at immutable commits; run no repository scripts or installs |
| Parsing | Standalone TypeScript syntax and compiler resolution; all import outcomes and skips retained | Reuse validated parser output; do not create evaluator edges or infer missing files |
| Framework adapters | One adapter selected by declared dependency precedence: Next.js, NestJS, React, Express, generic | Derive role eligibility from the actual selected adapter, not from all frameworks a repo happens to contain |
| Graph calculations | Pure folding, direct neighbours, traversals, fan counts and insights | Evals consume their results; the model gets no graph traversal tool |
| Storage | Files and edges stored with parser metadata, conventional roles and exact routes; source contents are not stored | Saved graph rows alone are insufficient to reproduce a model input |
| Organization access | Ordinary Clerk JWT, active organization, security invoker reads and Supabase RLS | Offline experiments use public frozen inputs and need no privileged database reader |
| Pipeline lifecycle | New run identities fence updates and completion; reruns replace snapshots atomically | Dataset provenance uses repository commit and content hashes, not a mutable analysis identity |
| Realtime | Private broadcasts and event triggered reconciliation; no database polling | Evaluation adds no subscription or polling requirement |
| Explanation context | Target members plus endpoints of their direct parser edges; full selected sources, neighbour exports and first 50 lines | Share the exact context preparation, not a second approximate prompt input builder |
| Explanation generation | JSON explanation and optional semantic role returned in one model call | Role evaluation must exercise this combined behaviour |
| Production cache | Lookup inside the root trace; key includes model, prompt text and context identity; writes are fenced by run | Preserve zero model calls on hits; add context preparation versioning when the input contract changes |
| Source freshness | Live Explain checks HEAD and selected contents; generation reads hash verified sources at the analysed commit | Offline experiments replay immutable inputs without a live HEAD freshness gate |
| Tracing | Root trace receives identity; model child receives messages on misses; cache hits have no model child | Root diagnostics must be enough to check cached prose without refetching excerpts |
| Rendering | Paths from the whole map become links; fetched answers remain in browser state across selections | The renderer's path list is too broad for evaluation; merely revisiting a selection is not a new served answer |
| Next caching | Cache Components and partial prefetching enabled; organization reads explicitly wait for a live connection; map URLs carry a run identity | Keep the explanation content cache distinct from navigation caches and browser retained answers |
| AI role display | Inferred roles overlay generic roles; conventional roles and routes remain authoritative | Dataset references come from parser conventions, never from cached AI roles |
| Configuration | Existing terminal commands explicitly load the local env file; application startup validates Clerk and Supabase settings | Environment loading and command specific validation must be separate |
| Demo agent | Calculator uses another trace project and explicitly overrides tracing configuration | Reuse the model factory, not the calculator runner, cache or project overrides |
| Verification | Terminal assertion scripts already exercise parser, graph, cache, rendering and database invariants | Extend that style; add no test runner or browser automation |

There is also an older explanation storage table. Current explanations use the
content keyed cache. Neither table becomes an evaluation result store.


## Why the revised scope is smaller

The first draft combined an architecture inventory, implementation guidance and
the acceptance contract. It also proposed adding external import and route facts
to generator inputs and changing the production prompt before measuring it.
Those changes would alter the baseline. The revised contract keeps existing
generation behaviour and uses evaluator metadata outside the model messages.

The live checker belongs at the existing explanation boundary because the root
trace, cache identity, parser context and returned prose already meet there.
A hosted evaluator is possible, but adds a deployment and a separate coverage
setting. Replacing the explanation service has no measurement benefit.

Public frozen inputs provide reproducible experiments without privileged reads
of organization rows. The existing app reader needs a Clerk request, and graph
storage does not retain the source excerpts required for replay. Dataset examples
therefore carry verified source summaries and immutable repository provenance.

## Interpretation of the measurements

Path checking measures adherence to the explicitly supplied repository paths.
A disallowed relative spelling is a reference contract failure, not evidence
that the underlying file does not exist. The membership comparison is exact;
recognizing references in prose has a documented lexical boundary and reports
ambiguity instead of inventing certainty.

Convention labels are independent reference labels for the classifier, but the
dataset is operationally held out from classification, not guaranteed unseen by
the model. The exact current label intersection is component, hook, service and
model. Utility and configuration do not equal util and config.

A model judge provides a subjective usefulness assessment. Six human reviewed
anchors expose obvious disagreement before the main comparison. Agreement with
six anchors does not validate the judge generally. A judge using the generator's
model can retain self preference bias even when prompt identity is hidden.

## Pilot size and operational choices

The initial pilot selects 32 role examples and 24 explanation contexts. This
gives explicit per role and file/folder denominators within a bounded run. It is
a pilot, not a statistically powered benchmark or a release threshold. Corpus
selection is frozen before predictions, so observed answers cannot determine
which examples remain in the report.

One uncached full pilot needs at most 134 model calls: 32 role generations,
48 explanation generations, 48 answer judgments and six calibration judgments.
There are no automatic retries. A validated cached answer is a replay, not a new
independent sample. Failed or incomplete attempts keep their evidence.

The added feedback budget is two seconds per live explanation after the existing
trace delivery path. This is a latency ceiling, not a claim about measured
LangSmith performance. If actual delivery cannot meet it, report the timeout
and reconsider delivery separately rather than extending the budget silently.

A genuine retired prompt was not established by the inspected history. Archiving
the current prompt creates a reproducible current baseline, not an older one.
Missing historical text must stop that comparison instead of forcing a production
edit or relabelling a reconstruction as authentic.

## Implementation pointers

These are locations in the inspected checkout, not additional phase requirements.

| Existing seam | Reuse |
|---|---|
| `lib/explanation-context.mts` | Direct neighbours, folded membership and source summaries |
| `lib/explain.mts` | Traced cache read, response validation and freshness lifecycle |
| `lib/ai-client.mts` | Shared model construction, pinned generator and zero price ceiling |
| `lib/explanation-store.ts` | Existing organization scoped cache reads and fenced writes |
| `lib/supabase/server.ts` | Request authenticated reader; keep out of offline experiments |
| `components/map/detail-pane.tsx` | Retained answers and diagnostic surface |
| `scripts/check-explain.mts` | Existing terminal assertions and mocked transport approach |

No application code, dependency, model request or deployed schema was changed by
this documentation revision.
