import assert from "node:assert/strict";
import { AuthenticationError, NotFoundError, PermissionDeniedError } from "langsmith";
import { confirmSubmittedTrace } from "../lib/first-agent-tracing.mts";

const notFound = new NotFoundError(404, { detail: "resource not found" }, "resource not found", new Headers());
let attempts = 0;
await confirmSubmittedTrace(async () => {
  if (++attempts < 3) throw notFound;
  return { id: "submitted-trace" };
});
assert.equal(attempts, 3, "A new trace must survive temporary 404 responses.");

for (const error of [
  new AuthenticationError(401, {}, "Invalid key", new Headers()),
  new PermissionDeniedError(403, {}, "Wrong workspace", new Headers()),
  new Error("Network failure"),
]) {
  attempts = 0;
  await assert.rejects(confirmSubmittedTrace(async () => { attempts++; throw error; }),
    (actual: unknown) => actual === error);
  assert.equal(attempts, 1, "Other errors must fail immediately.");
}

attempts = 0;
await assert.rejects(confirmSubmittedTrace(async () => { attempts++; throw notFound; }),
  (actual: unknown) => actual === notFound);
assert.equal(attempts, 6, "A permanently missing trace must fail after bounded retries.");
console.log("Trace verification checks passed: delayed visibility, immediate failures, bounded retries.");
