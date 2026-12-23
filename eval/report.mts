import type { PathResult } from "../lib/path-checker.mts";
import type { Recording } from "../lib/path-feedback.mts";
import type { Explanation } from "../lib/explanation-data.mts";
import type { FrozenExample } from "./data.mts";

export const ratio = (numerator: number, denominator: number) => denominator === 0 ? null : numerator / denominator;
export interface EvaluationRow {
  id: string;
  providerCompleted: boolean;
  value?: Explanation;
  path?: PathResult;
  recording?: Recording;
  judgment?: { specific_enough: boolean; reason: string };
  judgeError?: string;
  error?: string;
  replay: boolean;
  judgeReplay?: boolean;
  roleRecording?: Recording;
  usefulnessRecording?: Recording;
}
export function roleReport(planned: FrozenExample[], rows: EvaluationRow[]) {
  const completed = rows.filter((row) => row.providerCompleted), valid = completed.filter((row) => row.value);
  const correct = completed.filter((row) => row.value?.role === planned.find((example) => example.id === row.id)?.reference.role);
  const roles = [...new Set(planned.map((row) => row.reference.role))];
  const missing = planned.filter((example) => !completed.some((row) => row.id === example.id)).map((row) => row.id);
  const unconfirmedFeedback = rows.filter((row) => row.providerCompleted && (row.roleRecording !== "confirmed" ||
    (row.path?.score !== undefined && row.path.score !== null && row.recording !== "confirmed"))).map((row) => row.id);
  return { status: !planned.length ? "unavailable" : missing.length || unconfirmedFeedback.length ? "partial" : "complete",
    planned: planned.length, completed: completed.length, valid: valid.length, correct: correct.length,
    completion: ratio(completed.length, planned.length), validOutputRate: ratio(valid.length, completed.length), accuracy: ratio(correct.length, completed.length),
    perRole: roles.map((role) => ({ role, completed: completed.filter((row) => planned.find((example) => example.id === row.id)?.reference.role === role).length,
      correct: correct.filter((row) => planned.find((example) => example.id === row.id)?.reference.role === role).length })),
    confusion: roles.map((role) => ({ expected: role, predictions: Object.fromEntries([...roles, "repository", "util", "config", "invalid_output"].map((prediction) =>
      [String(prediction), completed.filter((row) => planned.find((example) => example.id === row.id)?.reference.role === role &&
        (row.value?.role ?? "invalid_output") === prediction).length])) })),
    missing, unconfirmedFeedback, replays: rows.filter((row) => row.replay).length,
    roleRecordingConfirmed: rows.filter((row) => row.roleRecording === "confirmed").length,
    errors: rows.filter((row) => row.error).map((row) => ({ id: row.id, error: row.error })),
    interpretation: "Agreement with eligible convention roles on an operational holdout; not accuracy on ambiguous files or proof of absence from pretraining." };
}
export function explanationReport(planned: FrozenExample[], rows: EvaluationRow[]) {
  const valid = rows.filter((row) => row.value), scored = valid.filter((row) => row.path?.score !== null && row.path?.score !== undefined);
  const judged = valid.filter((row) => row.judgment), positive = judged.filter((row) => row.judgment?.specific_enough);
  const missing = planned.filter((example) => !rows.some((row) => row.id === example.id && row.providerCompleted && row.value &&
    row.path?.score !== null && row.path?.score !== undefined && row.recording === "confirmed" && row.judgment && !row.judgeError && row.usefulnessRecording === "confirmed")).map((row) => row.id);
  return { status: !planned.length ? "unavailable" : missing.length ? "partial" : "complete", planned: planned.length, providerCompleted: rows.filter((row) => row.providerCompleted).length,
    valid: valid.length, pathCoverage: ratio(scored.length, valid.length), pathPassRate: ratio(scored.filter((row) => row.path?.score === 1).length, scored.length),
    judgeCoverage: ratio(judged.length, valid.length), usefulness: ratio(positive.length, judged.length),
    pathOutcomes: Object.fromEntries(["pass", "fail", "ambiguous", "checker_error", "invalid_output"].map((status) => [status, valid.filter((row) => row.path?.status === status).length])),
    usefulnessRecordingConfirmed: rows.filter((row) => row.usefulnessRecording === "confirmed").length,
    recordingConfirmed: rows.filter((row) => row.recording === "confirmed").length, replays: rows.filter((row) => row.replay).length,
    judgeReplays: rows.filter((row) => row.judgeReplay).length, missing,
    errors: rows.filter((row) => row.error || row.judgeError).map((row) => ({ id: row.id, provider: row.error, judge: row.judgeError })),
    interpretation: "Usefulness is subjective model judgment; the judge shares the generator model and may prefer its own style." };
}
export function pairedReport(planned: FrozenExample[], current: EvaluationRow[], previous: EvaluationRow[]) {
  const required = (row: EvaluationRow | undefined) => row?.value && row.path?.score !== null && row.path?.score !== undefined &&
    row.recording === "confirmed" && row.judgment && !row.judgeError && row.usefulnessRecording === "confirmed";
  const paired = planned.filter((example) => required(current.find((row) => row.id === example.id)) && required(previous.find((row) => row.id === example.id)));
  return { status: !planned.length ? "unavailable" : paired.length === planned.length ? "complete" : "partial", pairedCount: paired.length,
    excluded: planned.filter((row) => !paired.includes(row)).map((row) => row.id),
    current: explanationReport(paired, current.filter((row) => paired.some((example) => example.id === row.id))),
    previous: explanationReport(paired, previous.filter((row) => paired.some((example) => example.id === row.id))),
    fullDatasetWinner: null };
}
export function trafficGroups(rows: { group: string; path?: PathResult; recording?: Recording }[]) {
  return Object.fromEntries(["generated", "fresh_cache", "stale_cache"].map((group) => {
    const prose = rows.filter((row) => row.group === group), scored = prose.filter((row) => row.path?.score !== null && row.path?.score !== undefined);
    const passes = scored.filter((row) => row.path?.score === 1);
    return [group, { V: prose.length, S: scored.length, K: passes.length,
      violations: prose.reduce((sum, row) => sum + (row.path?.violations.length ?? 0), 0),
      ambiguous: prose.filter((row) => row.path?.status === "ambiguous").length,
      checkerErrors: prose.filter((row) => row.path?.status === "checker_error").length,
      invalidOutputs: prose.filter((row) => row.path?.status === "invalid_output").length,
      coverage: ratio(scored.length, prose.length), pass_rate: ratio(passes.length, scored.length),
      zeroReferencePasses: passes.filter((row) => row.path?.zeroReferences).length,
      recordingConfirmed: prose.filter((row) => row.recording === "confirmed").length }];
  }));
}
