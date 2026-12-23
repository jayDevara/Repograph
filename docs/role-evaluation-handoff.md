# Role evaluation handoff — 29 November 2026

This is a continuity record for the next chat, not a claim that the target has been achieved. Read `AGENTS.md`, `docs/specs/role-accuracy.md`, and the current implementation before acting. This document summarizes the relevant conversation; it is not a verbatim transcript.

## Latest resumed run — 29 November 2026 (supersedes the older state below)

The new `OPENROUTER_API_KEY` was confirmed present in `.env.local`, equal to the
effective loaded key, and without outer whitespace. Its value was never printed.
OpenRouter's read-only key metadata endpoint accepted it with HTTP 200 and reported
`is_free_tier: true`; that endpoint did not establish remaining daily calls.
EU LangSmith tracing was configured. The sandbox denied the metadata network
request (`EACCES`); the authorized network-enabled check and evaluation ran.

Resumed the unchanged `pnpm eval:roles-candidate`. Latest complete summary file:

`eval/reports/role-trial-1795938747517.json`

| Set | Completed / valid | Exact matches | Paths: pass / fail / ambiguous | Cache replays |
| --- | --- | --- | --- | --- |
| Baseline | 32 / 32 | 12/32 (37.5%) | 12 / 18 / 2 | 32 |
| Candidate development | 32 / 32 | 32/32 (100%) | 19 / 9 / 4 | 0 |
| Frozen validation v2 | 20 / 20 | 18/20 (90% of completed only) | 13 / 4 / 3 | 0 |

There were no checker errors or invalid outputs among completed answers.
Development matched 8/8 for each role. Validation matched component 8/8, hook
6/8, service 2/2, and model 2/2; six service and six model outputs remain missing.
The two definite mismatches were `stories/usePromise.story.tsx` and
`stories/usePageLeave.story.tsx`, both expected hook and predicted component.
Do not tune the candidate using these validation answers.

The next validation call was blocked by `free-models-per-day`, reported limit 50,
remaining 0, `limit_source: openrouter_free_tier_daily`. Twelve validation outputs
are missing, including the blocked request; these are not twelve wrong answers.
The fresh response reported reset epoch `1795996800000`: **30 November 2026,
5:30 AM IST**. No further model calls were attempted after the quota stop.

The numerical target is **not demonstrated**. It still requires all 12 remaining
validation outputs to be valid exact matches, yielding 30/32 (93.75%). Resume the
SAME command after quota becomes available, retaining all cached results and the
reserved v2 set. Do not replace the prompt, model, labels, scoring, or data. The
run generated 32 development and 20 validation answers; provider-reported quota
is recorded as returned, without inferring allowance from this count.

Recording remains partial: baseline role feedback confirmed 30/32 and scored path
feedback 14/30; development role feedback 31/32 and scored path feedback 26/28;
validation role feedback 20/20 and scored path feedback 17/17. HTTP 404 feedback
warnings occurred. Local role scores are preserved; do not claim all remote
recordings are confirmed. Development path failures were below baseline (9 vs
18), but role matching does not establish prose correctness.

Detailed reports:

- `eval/reports/repograph-eval-roles-baseline-b2971832-4954-4ea7-82c8-307a565afc20.json`
- `eval/reports/repograph-eval-roles-candidate-ultra-dcd3305f-8ed15734-b0a9-482a-b1c6-697919684da4.json`
- `eval/reports/repograph-eval-roles-holdout-ultra-dcd3305f-00f238af-8121-4f0e-abe0-277b9245ca79.json`

Prompt and dataset fingerprints match those documented below; pre/post file hashes
also confirmed the policy, archived full candidate prompt, and both manifests
were unchanged. Production was unchanged. The command exited 1. No implementation
changes, package installations, or browser acceptance checks were made. Only this
continuity record was updated alongside generated evaluation artifacts.

## Previous handoff (historical; latest resumed run above takes precedence)

### User's objective and latest request

The user wants to check whether Repograph can reach at least 93% role correctness, without inventing facts, moving/renaming source files, changing parser facts, weakening checks, or manipulating labels. The user says they have a new API key and wants to continue evaluation in a new chat. **The new key's configuration, validity, and available request allowance have not been checked.** Do not print secrets. The user has already authorized these public-repository evaluation calls to OpenRouter and EU LangSmith. Do not run paid models, buy credits, install packages, or change production merely to reach a number.

This turn only created the handoff; it did not run an evaluation or change an API key.

## Exact current state

- Production is unchanged: original explanation instructions and `nvidia/nemotron-3.5-lightning-20260807:free`.
- Experimental candidate: `nvidia/nemotron-3-ultra-550b-a55b:free`.
- Current candidate full prompt SHA-256: `dcd3305f422883619037d0c60a2717c13021bd02650cc377e1fd7baf3f63d2a9`.
- Candidate instructions are the baseline prompt plus `eval/prompts/role-policy.txt`. The exact full prompt is archived at `eval/prompts/role-candidate-dcd3305f422883619037d0c60a2717c13021bd02650cc377e1fd7baf3f63d2a9.txt`.
- Baseline prompt hash: `64d2d0820db46d5252706f7c5a11f6589c4e289849d56993a6b21032694d8d25`.
- **The current candidate has ZERO completed generations. It has not passed development or validation.**
- Required threshold: at least **30/32 = 93.75%** valid exact role matches in BOTH development and fresh validation. Each set contains eight hook, component, model, and service examples.
- This is agreement with existing framework/naming-convention labels, not independently reviewed semantic correctness or proof of generalization to all repos. Path grounding is measured separately; role accuracy does not establish explanation correctness.

## Latest actual run (takes precedence over older status summaries)

User ran `pnpm eval:roles-candidate`. Complete report:

`eval/reports/role-trial-1795937788454.json`

Results:

- Baseline: all 32 answers replayed from local cache, 12/32 correct (37.5%); no new baseline model calls.
- All 32 baseline role-feedback recordings confirmed. Four baseline PATH-feedback recordings unconfirmed with HTTP 404. Local baseline scores remain available. The logger does not identify which delivery/confirmation request returned 404; do not claim these warnings prove feedback is permanently absent remotely.
- Publishing `roles-holdout` 32/32 only uploaded examples to LangSmith; it did NOT evaluate them.
- The FIRST candidate model request was blocked: `free-models-per-day`, limit 50, remaining 0, `limit_source: openrouter_free_tier_daily`.
- Candidate: completed 0, accuracy null, all 32 missing. This is unmeasured, not 0% accuracy or 32 proven wrong answers.
- `holdout: null`: no validation generations started.
- Provider-reported reset epoch `1795996800000` = 30 November 2026, 00:00 UTC = **5:30 AM IST**. This is a historical response, not a fresh quota check.
- `productionChanged: false`; command exited 1.
- Summary `role_target_not_met` covers blocked/incomplete execution as well as measured failure. Here it means not demonstrated.
- `pathNonRegression: true` is currently calculated from raw fail counts even when candidate has zero answers. It is NOT evidence of improvement or a valid non-regression result without complete output coverage. Do not promote on that field alone.

`eval/reports/role-accuracy-status.json` remains useful for preparation/history, but predates this latest user run. Do not mistake it for the newest report.

## Resume without restarting or spending unnecessarily

1. Read the spec, latest report, `eval/role-trial.mts`, `eval/run.mts`, `lib/ai-client.mts`, and `scripts/environment.mts`.
2. Confirm the new OpenRouter key is configured in `.env.local` as `OPENROUTER_API_KEY`, without printing its value. A browser login does not change this project's key. Do not assume a different key/account bypasses provider-wide enforcement. If useful, perform a read-only metadata preflight; a credit balance or `limit_remaining` is money, not a remaining-call count.
3. Preserve the current prompt, model, manifests, snapshots, cache, and old reports. Run from `D:\repograph`:

   ```powershell
   pnpm eval:roles-candidate
   ```

4. The command replays baseline cache, evaluates 32 candidate development examples, and ONLY evaluates validation if development reaches 30/32 with complete valid coverage. It can need **64 fresh calls** for this current prompt.
5. If quota runs out, stop dependent work, preserve results, and resume the SAME command after quota becomes available. Cache entries are bound to task, actual model, prompt and input; a new key alone does not invalidate saved answers. Do not erase `.cache/evals`.
6. Report completion, valid outputs, exact role matches per set, path outcomes, and recording status separately. Save/report links and exact failure reasons. Do not present partial accuracy as a completed target.
7. The command itself does **not** promote production. Any proposed production change must satisfy the spec and complete checks; role matching alone is insufficient to claim all explanations are correct.

OpenRouter's publicly documented ordinary free allowance at the time checked was 50 requests/day shared across free variants, and 20/minute; failed attempts count. Thus 64 fresh calls require at least two available daily allowances, with no other usage. An unused key does not by itself prove unused quota. The existing runner has concurrency 1, no automatic model retries, and stops further calls on the daily-quota error. Do not use account/key rotation as a promised quota workaround.

Official reference checked: https://openrouter.ai/collections/free-models

## Frozen evaluation data

Development manifest (32 role examples, also contains explanation examples):

`eval/data/manifest-8c1c25f44d3a2f66bb20a876b31c9e2f53276cbfdedbe9ca9815554859d4c743.json`

Development role fingerprint:
`503903b11594a2e6138bf20955e0ec9d2e87f285190789ad3eef718f5e6c79b7`

Active fresh validation v2 (32 roles, currently unmeasured):

`eval/role-trial-v2-data/manifest-1fde0e9629d8c4354b38a1ce882cfecfcbd03e117c6d2923e53bef5a6d7495d1.json`

Validation role fingerprint:
`cb097e6f6a2b122bf731befb78d82215b6ce419b1bd207157ca17c34cc825819`

This set excludes all 64 prior target contents, has 32 unique target hashes, eight per role, and no target-content overlap with previously shown neighbour context. Snapshots are frozen. Do not regenerate/swap examples to improve the result. The runner reserves the holdout against prompt/model changes once development passes.

Latest dataset links (examples uploaded, not proof of completed results):

- Development: https://eu.smith.langchain.com/o/800b52c9-8dbc-4527-a146-9f2e6220f6ba/datasets/6d9ceed5-564c-49b7-9310-5d5cf1800f26
- Validation: https://eu.smith.langchain.com/o/800b52c9-8dbc-4527-a146-9f2e6220f6ba/datasets/1a5d9878-c7f9-4360-b153-a1d86cded7d5

## Why the prompt and validation changed

Original production baseline scored 12/32 (37.5%). First experimental policy with Lightning reached 28/32 (87.5%); its four misses concerned service ownership and service tests. A second candidate regressed and was quota-interrupted (21 completed, 20 valid, 17 correct); no completed accuracy claim.

An earlier policy hash `f48c297a3ab26d45b8bcc230f31118c0e5d0c38efd0a3cf17f1e624f8bbe51f2` with Ultra reached 32/32 development, but failed the first holdout: 14 completed, 10 correct, four definite misses, 18 missing after quota exhaustion. Even perfect remaining answers could only reach 28/32, below the threshold. It was NOT a successful 93% validated candidate.

Those four misses were `stories/useCss.story.tsx`, `stories/useScroll.story.tsx`, `stories/useEvent.story.tsx`, and `stories/useError.story.tsx`. The adapter's use-prefixed filename convention takes precedence over JSX, but our candidate policy said JSX stories were components. The explanations could describe the stories truthfully while disagreeing with the convention label.

The current `dcd3305f...` policy fixes that generic precedence conflict, without altering labels or adapter/parser code. It still requires truthful descriptions of stories/tests. Because the first holdout's failures were inspected, that set was retired from independent validation and a fresh v2 was frozen. Do not silently reuse the inspected set as unseen validation.

Relevant historical reports:

- First 28/32 Lightning result: `eval/reports/role-trial-1795933488085.json`
- Second partial/regressed candidate: `eval/reports/role-trial-1795934000584.json`
- Earlier Ultra development 32/32: `eval/reports/repograph-eval-roles-candidate-ultra-f48c297a-b9cb8715-2ce6-4d35-b4bb-5c3dec8ebe1b.json`
- Earlier Ultra failed holdout summary: `eval/reports/role-trial-1795935681208.json`
- Current candidate/fresh data preparation: `eval/reports/role-trial-1795936689370.json`

Earlier Ultra path outcomes also had failures (development: 19 pass, 8 fail, 5 ambiguous; first validation: 8 pass, 3 fail, 3 ambiguous). Never equate its 100% development role agreement with 100% factual/path accuracy.

## Earlier conversation and implementation context

The screenshots were another project's custom `cartograph` scripts, not universal pnpm commands. Repograph's `eval:traffic` handles path-grounding traffic and fake-path controls; screenshot commands `eval:paths --splice` do not automatically exist here. Local scripts execute on the PC; LangSmith stores remote datasets/traces/feedback, while local manifests/cache/reports also exist. LangGraph, LangSmith and Supabase are not interchangeable storage locations. Unsupported references can occur in generated prose even if no such file exists in the repo; traffic summary `violations: 6` must not be assumed to mean six distinct paths without row-level evidence.

The old missing-manifest usage errors were fixed by resolving the single default manifest, with explicit selection required when ambiguous. `eval:calibrate` and `eval:compare` still legitimately need reviewed calibration anchors and authentic historical prompt provenance. Do not fabricate these to make commands pass. The generic comparison/judge pipeline is distinct from this exact-match role trial.

Implementation touchpoints: `eval/role-trial.mts`, `eval/prepare.mts`, `eval/commands.mts`, `eval/run.mts`, `eval/provenance.mts`, `lib/explanation-generation.mts`, `scripts/check-evals.mts`, `package.json`, `docs/evals.md`, `docs/specs/role-accuracy.md`. `eval:roles-prepare` prepares only, without model calls or LangSmith publication. All AI clients go through the one shared factory; cache reads for generation remain inside traces. The optional experimental model override is bound to actual requests and cache/provenance; production defaults are unchanged.

Past verification passed: eval assertions with mocked outbound calls, TypeScript, lint (one existing skill-template warning), and Next production build. Sandbox build hit installed tslib access denial; the authorized outside-sandbox build passed. No browser acceptance was automated and no packages were installed. New code changes require appropriate fresh checks; don't rerun model calls merely as a code smoke test.

The working tree contains extensive pre-existing changes/untracked files. Do not reset, revert, clean, commit, or delete these. No agents were delegated. Applicable experiment skill previously used: `C:/Users/nagaj/.codex/skills/langchain-agent-experiments/SKILL.md`; its references must be accessed according to its instructions if needed.
