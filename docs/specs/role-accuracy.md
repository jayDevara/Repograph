# Role accuracy experiment

## Request

Improve role agreement toward at least 93% without altering repository code,
parser facts, graph edges, reference labels or the scoring rules.

## Behaviour

Keep the existing production prompt and its recorded results as the baseline.
Test an appended, general role policy through the normal combined explanation
and classification call. Define every allowed role, select the target's role
rather than a neighbour's, and preserve literal path grounding. Never include
example identities, expected answers or a lookup table in model messages.

Use the original 32 role examples as development data. Before generation, freeze
32 additional targets, eight per eligible role, from validated immutable public
snapshots. Extend the public corpus when coverage requires it. Exclude previously
selected target contents and duplicate target contents. Select deterministically
before looking at predictions. Record corpus provenance and any overlap of
neighbour context; this is a convention-labelled file holdout, not independently
reviewed semantic truth or proof of generalization to arbitrary repositories.

Preserve the original dataset and reports. Publish candidate runs as separate
LangSmith experiments, using the shared AI factory and zero price
ceiling, normal response validation and traced content cache. Archive the exact
baseline and candidate prompt text and hashes. No fabricated historical prompt
or judge calibration is needed for this exact role comparison.

The baseline retains its original model and settings. A candidate may use the
verified zero-price Nemotron 3 Ultra route when prompt-only development screens
show persistent mistakes on the original Lightning route. This is an explicit
experiment, never an automatic fallback. Keep other settings identical. Cache
identity and experiment provenance include the actual model. Holdout reservation
also includes the model, so changing a model after inspecting validation answers
requires a new holdout. Production retains its original model until all gates pass.

Run the candidate on development data first. A complete set of 32 valid answers
with at least 30 exact matches permits one evaluation on the frozen holdout.
The numerical target requires at least 30 matches on each set with no missing
or invalid answers. Report each role separately and all path-check outcomes.
Do not combine role agreement with path grounding or usefulness into one score.
Feedback confirmation failures remain visible and keep experiment recording
partial; they do not change local role scores. No retry or relaxed check is added.

A small, declared development screen may exercise known development failures and
one representative of each role before a full run. Archive its prompt and normal
traced outputs. It does not replace the 32-example development gate or consume
the untouched holdout. A full run with the identical prompt may replay screened
answers from its content cache; disclose those replays.

Do not tune on the holdout after inspecting its answers. A failed holdout is a
failed result. Do not silently remove cases, relabel references or cherry-pick
cached answers. Prompt revisions have distinct hashes and cache entries.

The first holdout failed: four inspected Storybook filenames matched the adapter's
hook-name convention before JSX, while the candidate policy preferred component.
Keep that failure and its original references. Correct the candidate's general
rule precedence to match the declared convention-agreement task, while describing
the actual story/demo code truthfully. Retire the inspected set from validation.
Freeze a second 32-target set before new predictions, excluding target contents
from both the original development set and the entire retired holdout. Acquire
additional public snapshots if needed for eight examples per eligible role.
Disclose overlap of neighbour context. Never re-score the old set as unseen.

A preparation-only command freezes and archives the next candidate and dataset
without any model call or LangSmith publication. This permits useful preparation
when the provider's daily quota is exhausted. Preparation never claims the target
or changes production. New validation still requires the unchanged full-set gates.

Only promote a candidate to production after both measured role targets pass
and development path failures do not increase relative to the baseline. Preserve
the original archived prompt on promotion and let the normal prompt cache key
invalidate prior answers. Explain all remaining path failures and the limits of
the measured result. No automatic claim of hallucination-free prose is allowed.

## Acceptance

The terminal report identifies both datasets, prompt hashes, exact counts,
all mismatches, separate path outcomes, cache replays, recording state and direct
LangSmith dataset links. At least 30 of 32 matches on each set is the 93% target.
If not achieved, the report says so and production stays at its previous version.
Types, lint, build and focused deterministic checks pass. Browser inspection
remains manual.
