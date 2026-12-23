export const PATH_EVALUATOR_VERSION = "literal-paths-v1";
export interface PathEvidence {
  allowed: string[];
  external: string[];
  routes: string[];
}
export interface ReferenceSpan {
  start: number;
  end: number;
  spelling: string;
  kind: "repository" | "external" | "route" | "url" | "ambiguous";
}
export interface PathResult {
  version: string;
  status: "pass" | "fail" | "ambiguous" | "checker_error" | "invalid_output";
  score: 0 | 1 | null;
  spans: ReferenceSpan[];
  violations: string[];
  occurrences: number;
  ambiguous: number;
  zeroReferences: boolean;
}
const extension = /\.(?:tsx?|mts|cts|jsx?|mjs|cjs|json|md|css|scss|html|ya?ml|toml|sql|txt|svg|png|lock)$/i;
const dotfile = /(?:^|[/\\])\.env(?:\.local)?$/;
const location = /(?::[1-9]\d*(?::[1-9]\d*)?|#L[1-9]\d*(?:-L[1-9]\d*)?)$/;

/** A lexical membership check, not a claim verifier. Offsets are UTF-16 offsets in raw prose. */
export function checkPaths(text: string, evidence: PathEvidence): PathResult {
  const spans: ReferenceSpan[] = [];
  const allowed = new Set(evidence.allowed), external = new Set(evidence.external), routes = new Set(evidence.routes);
  function add(start: number, end: number, quoted: boolean) {
    if (quoted && text.slice(start, end) === ".") {
      spans.push({ start, end, spelling: ".", kind: "repository" }); return;
    }
    while (start < end && /[*“”‘’"'`<]/.test(text[start])) start++;
    while (end > start && /[*,;.!?“”‘’"'`>]/.test(text[end - 1])) end--;
    // Only unmatched closing punctuation belongs to the surrounding sentence.
    for (const [open, close] of [["(", ")"], ["[", "]"]]) {
      while (text[end - 1] === close && text.slice(start, end).split(close).length > text.slice(start, end).split(open).length) end--;
    }
    while (text[start] === "(" || text[start] === "[") {
      const open = text[start], close = open === "(" ? ")" : "]";
      if (text[end - 1] !== close) { start++; continue; }
      // A surrounding pair wraps a reference; internal route groups stay intact.
      if (text.slice(start + 1, end - 1).includes("/") || text.slice(start + 1, end - 1).includes(".")) { start++; end--; }
      else break;
    }
    const original = text.slice(start, end);
    if (/^https?:\/\//i.test(original)) { spans.push({ start, end, spelling: original, kind: "url" }); return; }
    end -= original.match(location)?.[0].length ?? 0;
    const spelling = text.slice(start, end);
    if (!spelling) return;
    let kind: ReferenceSpan["kind"] | undefined;
    if (external.has(spelling)) kind = "external";
    else if (routes.has(spelling)) kind = "route";
    else if (!quoted && spelling === "and/or") return;
    else if (!quoted && /\s/.test(spelling)) kind = "ambiguous";
    else if (extension.test(spelling) || dotfile.test(spelling)) kind = "repository";
    else if (allowed.has(spelling) || (quoted && /\b(?:folder|directory|module)\s+[`"'*]*$/i.test(text.slice(0, start)))) kind = "repository";
    else if (spelling.startsWith("/")) kind = "ambiguous";
    else if (/[/\\]/.test(spelling) || (quoted && spelling === ".")) kind = "repository";
    else if (/[\p{L}_$][\w$-]*\.[\p{L}_$]/u.test(spelling)) kind = "ambiguous";
    if (kind) spans.push({ start, end, spelling, kind });
  }
  // Mask URLs first so link labels containing spaces/backticks are still scanned
  // independently. Mask only link delimiters; brackets inside paths remain literal.
  const masked = text.split("");
  for (const url of text.matchAll(/https?:\/\/[^\s<>`"']+/giu)) {
    add(url.index, url.index + url[0].length, false);
    for (let index = url.index; index < url.index + url[0].length; index++) masked[index] = " ";
    if (text.slice(url.index - 2, url.index) === "](") {
      masked[url.index - 1] = masked[url.index - 2] = " ";
      let depth = 1;
      for (let index = url.index - 3; index >= 0; index--) {
        if (text[index] === "]") depth++;
        if (text[index] === "[" && --depth === 0) { masked[index] = " "; break; }
      }
    }
  }
  const scan = masked.join("");
  const tokens = [...scan.matchAll(/`([^`\n]+)`|"([^"\n]+)"|'([^'\n]+)'|[^\s`"']+/gu)];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index], raw = token[0], start = token.index;
    const quoted = token[1] !== undefined || token[2] !== undefined || token[3] !== undefined;
    if (quoted) { add(start + 1, start + raw.length - 1, true); continue; }
    // Preserve unquoted multiword paths as ambiguity instead of passing a basename.
    const next = tokens[index + 1];
    if (next && /[/\\]/.test(raw) && !extension.test(raw.replace(/[.,;]+$/, "")) &&
      !raw.endsWith("/") && /^ +$/.test(text.slice(start + raw.length, next.index)) &&
      (extension.test(next[0].replace(/[.,;]+$/, "")) || next[0].replace(/[.,;]+$/, "").endsWith("/")) && !external.has(raw) && !routes.has(raw)) {
      add(start, next.index + next[0].length, false); index++; continue;
    }
    add(start, start + raw.length, false);
  }
  spans.sort((a, b) => a.start - b.start);
  const references = spans.filter((span) => span.kind === "repository");
  const invalid = references.filter((span) => !allowed.has(span.spelling));
  const violations = [...new Set(invalid.map((span) => span.spelling))];
  const ambiguous = spans.filter((span) => span.kind === "ambiguous").length;
  const status = !text.trim() ? "invalid_output" : violations.length ? "fail" : ambiguous ? "ambiguous" : "pass";
  return { version: PATH_EVALUATOR_VERSION, status, score: status === "pass" ? 1 : status === "fail" ? 0 : null,
    spans, violations, occurrences: invalid.length, ambiguous, zeroReferences: references.length === 0 };
}
