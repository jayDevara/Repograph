import assert from "node:assert/strict";
import { checkPaths } from "../lib/path-checker.mts";
const evidence = { allowed: ["src/client.ts"], external: ["next/server", "@scope/pkg"], routes: ["/api/users"] };
const fixtures: [string, string[], string, string?][] = [
  ["Uses src/client.ts.", ["src/client.ts"], "pass"],
  ["Uses **src/client.ts**.", ["src/client.ts"], "pass"],
  ["Calls src/client.ts:12:3.", ["src/client.ts"], "pass"],
  ["Reads src/client.ts#L12-L20.", ["src/client.ts"], "pass"],
  ["Uses src/missing.ts.", ["src/missing.ts"], "fail"],
  ["Uses extra/src/client.ts.", ["extra/src/client.ts"], "fail"],
  ["Uses ./client.ts and client.ts.", ["./client.ts", "client.ts"], "fail"],
  ["Uses src/ and src/helpers.", ["src/", "src/helpers"], "fail"],
  ["Uses src/../src/client.ts.", ["src/../src/client.ts"], "fail"],
  ["Uses SRC/client.ts and src/client.TS.", ["SRC/client.ts", "src/client.TS"], "fail"],
  ["Uses src\\client.ts.", ["src\\client.ts"], "fail"],
  ["Uses C:\\repo\\client.ts.", ["C:\\repo\\client.ts"], "fail"],
  ["Imports next/server and @scope/pkg.", [], "pass", "external,external"],
  ["Imports @/lib/client.ts.", ["@/lib/client.ts"], "fail"],
  ["Handles /api/users.", [], "pass", "route"],
  ["Handles /api/unknown.", [], "ambiguous", "ambiguous"],
  ["See https://example.com/docs.", [], "pass", "url"],
  ["It reads and/or writes.", [], "pass"],
  ["Uses `and/or`.", ["and/or"], "fail"],
  ["A small helper.", [], "pass"],
  ["Uses `process.env`.", [], "ambiguous", "ambiguous"],
  ["Uses src/my file.ts.", [], "ambiguous", "ambiguous"],
];
for (const [text, expected, status, kinds] of fixtures) {
  const result = checkPaths(text, evidence);
  assert.deepEqual(result.spans.filter((span) => span.kind === "repository").map((span) => span.spelling), expected, text);
  assert.equal(result.status, status, text);
  if (kinds) assert.equal(result.spans.map((span) => span.kind).join(","), kinds, text);
  let cursor = 0;
  for (const span of result.spans) {
    assert.equal(span.start, text.indexOf(span.spelling, cursor), text);
    assert.equal(span.end, span.start + span.spelling.length, text);
    assert.equal(text.slice(span.start, span.end), span.spelling);
    cursor = span.end;
  }
}
for (const path of ["app/(shop)/[id]/page.tsx", "src/café.ts", "src/my file.ts", "."]) {
  const text = `Uses \`${path}\`.`;
  for (const present of [false, true]) {
    const result = checkPaths(text, { ...evidence, allowed: present ? [...evidence.allowed, path] : evidence.allowed });
    assert.equal(result.status, present ? "pass" : "fail", text);
    assert.deepEqual(result.spans, [{ start: 6, end: 6 + path.length, spelling: path, kind: "repository" }]);
  }
}
for (const extension of ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "json", "md", "css", "scss", "html", "yaml", "yml", "toml", "sql", "txt", "svg", "png", "lock"]) {
  assert.equal(checkPaths(`Uses absent.${extension.toUpperCase()}.`, evidence).score, 0);
}
for (const spelling of [".env", ".env.local"]) assert.equal(checkPaths(`Reads ${spelling}.`, evidence).score, 0);
assert.equal(checkPaths("", evidence).status, "invalid_output");
assert.equal(checkPaths("`process.env` and absent.ts", evidence).score, 0);
assert.equal(checkPaths("`process.env`", evidence).score, null);
const repeated = checkPaths("absent.ts absent.ts", evidence);
assert.deepEqual(repeated.violations, ["absent.ts"]);
assert.equal(repeated.occurrences, 2);
assert.equal(repeated.spans[1].start, 10);
assert.deepEqual(checkPaths("[src/missing.ts](https://example.com)", evidence).violations, ["src/missing.ts"]);
for (const text of ["[Read src/missing.ts](https://example.com)", "[Read `src/missing.ts`](https://example.com)",
  "[app/(shop)/[id]/page.tsx](https://example.com)"]) {
  const result = checkPaths(text, evidence);
  assert.equal(result.spans.filter((span) => span.kind === "url").length, 1);
  assert.equal(result.violations.length, 1);
  for (const span of result.spans) assert.equal(text.slice(span.start, span.end), span.spelling);
}
assert.deepEqual(checkPaths("Uses folder `helpers`.", evidence).violations, ["helpers"]);
assert.equal(checkPaths("Uses src/my folder/.", evidence).status, "ambiguous");
console.log("Path fixtures passed: literal candidates, exclusions, ambiguity, original offsets and score precedence.");
