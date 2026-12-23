import { githubRepository } from "../pipeline/github.mts";
import type { ExplanationContext } from "./explanation-context.mts";
import { hash, sourceSummary } from "./explanation-context.mts";

async function githubFetch(url: string) {
  const response = await fetch(url, { headers: { "User-Agent": "Repograph", Accept: "application/vnd.github.sha" },
    cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (response.status === 404) { await response.body?.cancel(); return null; }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Could not verify repository content with GitHub (HTTP ${response.status}). Try again later.`);
  }
  return response;
}

async function readSource(base: string, commit: string, path: string) {
  const response = await githubFetch(`${base}/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`);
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
      const response = await githubFetch(`https://api.github.com/repos/${repo.owner}/${repo.name}/commits/HEAD`);
      if (!response) throw new Error("The public repository is no longer available on GitHub.");
      const head = (await response.text()).trim();
      if (!/^[a-f\d]{40}$/.test(head)) throw new Error("GitHub did not return a valid repository commit.");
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
