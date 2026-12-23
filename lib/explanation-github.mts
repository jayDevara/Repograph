import { githubRepository } from "../pipeline/github.mts";
import type { ExplanationContext } from "./explanation-context.mts";
import { hash, sourceSummary } from "./explanation-context.mts";

const refAdvertisementType = "application/x-git-upload-pack-advertisement";
const refAdvertisementPrefix = "001e# service=git-upload-pack\n0000";

async function githubFetch(url: string, resource: "default branch" | "source file") {
  const accept = resource === "default branch" ? refAdvertisementType : "application/octet-stream";
  const response = await fetch(url, { headers: { "User-Agent": "Repograph", Accept: accept },
    cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (response.status === 404) { await response.body?.cancel(); return null; }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Could not read the ${resource} from GitHub (HTTP ${response.status}). Try again later.`);
  }
  return response;
}

async function readHead(repositoryUrl: string) {
  const response = await githubFetch(`${repositoryUrl}.git/info/refs?service=git-upload-pack`, "default branch");
  if (!response) throw new Error("The public repository is no longer available on GitHub.");
  if (response.headers.get("content-type")?.split(";")[0] !== refAdvertisementType || !response.body) {
    await response.body?.cancel();
    throw new Error("GitHub did not return a Git ref advertisement.");
  }

  // GitHub advertises HEAD first. Read one bounded pkt-line without downloading all refs.
  const offset = refAdvertisementPrefix.length;
  const bytes = Buffer.alloc(offset + 65520);
  const reader = response.body.getReader();
  let size = 0;
  let end: number | undefined;
  try {
    while (size < bytes.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, bytes.length - size);
      bytes.set(chunk, size);
      size += chunk.length;
      if (size < offset + 4) continue;
      if (end === undefined) {
        if (bytes.toString("latin1", 0, offset) !== refAdvertisementPrefix) break;
        const length = bytes.toString("latin1", offset, offset + 4);
        if (!/^[a-f\d]{4}$/i.test(length)) break;
        end = offset + Number.parseInt(length, 16);
        if (end < offset + 49 || end > bytes.length) break;
      }
      if (size < end) continue;
      const head = /^([a-f\d]{40}) HEAD(?:\0[^\n]*)?\n?$/.exec(bytes.toString("latin1", offset + 4, end))?.[1];
      if (head && !/^0+$/.test(head)) return head;
      break;
    }
  } finally { await reader.cancel(); }
  throw new Error("GitHub did not advertise a valid default-branch commit.");
}

async function readSource(base: string, commit: string, path: string) {
  const response = await githubFetch(`${base}/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`, "source file");
  if (!response) return null;
  if (!response.body) throw new Error(`GitHub returned no content for ${path}.`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new Error(`Cannot explain ${path}: source exceeds the 2 MiB read limit.`);
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}

export function repositorySources(repositoryUrl: string, commit: string, context: ExplanationContext) {
  const repo = githubRepository(repositoryUrl);
  const raw = `https://raw.githubusercontent.com/${repo.owner}/${repo.name}`;
  return {
    async staleness() {
      const head = await readHead(repo.url);
      for (const file of context.members) {
        const source = await readSource(raw, head, file.path);
        if (!source || hash(source) !== file.contentHash) return `Repository content changed since this analysis (${file.path}). Re-analyse to explain the current code.`;
      }
      return head !== commit ? "The repository has moved beyond the analysed commit. Re-analyse before requesting a current explanation." : null;
    },
    async contextSources() {
      const summaries: ReturnType<typeof sourceSummary>[] = [];
      const members = new Set(context.members.map((file) => file.path));
      let size = 0;
      // Bound source requests without dropping a single neighbour.
      for (let offset = 0; offset < context.files.length; offset += 6) {
        const batch = await Promise.all(context.files.slice(offset, offset + 6).map(async (file) => {
          const bytes = await readSource(raw, commit, file.path);
          if (!bytes || hash(bytes) !== file.contentHash) throw new Error(`Cannot verify the analysed content of ${file.path}. Re-analyse the repository.`);
          return sourceSummary(file, bytes.toString("utf8"), members.has(file.path));
        }));
        for (const summary of batch) {
          size += JSON.stringify(summary).length;
          if (size > 350000) throw new Error("This selection and all its neighbours exceed the explanation context limit. No incomplete context was sent.");
          summaries.push(summary);
        }
      }
      return summaries;
    },
  };
}
