import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { parseRepository } from "../../parser/index.mts";
import type { ParseResult } from "../../parser/types.mts";

/** Test-only source repository. Its graph is parsed at runtime, never checked in. */
export async function parseMapCheckRepository(): Promise<ParseResult> {
  const temporaryDirectory = await realpath(tmpdir());
  const root = await mkdtemp(join(temporaryDirectory, "repograph-map-check-"));
  const sources = new Map<string, string>();
  const groups = Array.from({ length: 32 }, (_, group) =>
    Array.from({ length: 8 + group % 7 }, (_, index) => {
      const name = index === 0 ? "index" : index === 7 ? "internal/index" : `file-${index}`;
      return `packages/group-${group}/src/${name}.${index % 3 === 1 ? "js" : "ts"}`;
    }));
  function specifier(source: string, target: string): string {
    const path = posix.relative(posix.dirname(source), target).replace(/\.[jt]s$/, "");
    return JSON.stringify(path.startsWith(".") ? path : `./${path}`);
  }
  try {
    for (const [group, members] of groups.entries()) {
      for (const [index, path] of members.entries()) {
        const lines = [`import ${specifier(path, "core/hub.ts")};`];
        if (index + 1 < members.length) lines.push(`import ${specifier(path, members[index + 1])};`);
        if (index === 0) {
          lines.push(`import ${specifier(path, groups[(group + 1) % groups.length][0])};`);
          lines.push(`export * from ${specifier(path, members[1])};`);
          lines.push(`void import(${specifier(path, members[2])});`);
        }
        sources.set(path, `${lines.join("\n")}\nexport const value = ${index};\n`);
      }
    }
    sources.set("core/hub.ts", "export const hub = true;\n");
    sources.set("core/long.ts", `${"// A source line.\n".repeat(599)}export const long = true;\n`);
    sources.set("core/cycle-a.ts", "import './cycle-b';\n");
    sources.set("core/cycle-b.ts", "export * from './cycle-c';\n");
    sources.set("core/cycle-c.ts", "void import('./cycle-a');\n");
    sources.set("isolated/one.ts", "export const one = 1;\n");
    sources.set("isolated/two.js", "export const two = 2;\n");
    sources.set("app/page.tsx", "export default function Page() { return null; }\n");
    sources.set("app/layout.tsx", "export default function Layout() { return null; }\n");
    sources.set("index.ts", `import ${specifier("index.ts", groups[0][0])};\nimport 'node:fs';\nimport './missing';\nimport './asset.css';\n`);
    sources.set("entry.js", `import ${specifier("entry.js", groups[groups.length - 1][0])};\n`);
    await Promise.all([...sources].map(async ([path, contents]) => {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents);
    }));
    await writeFile(join(root, "README.md"), "This temporary repository exercises map checks.\n");
    await writeFile(join(root, "asset.css"), "body {}\n");
    const result = await parseRepository(root);
    assert.deepEqual(result.files.map((file) => file.path).sort(), [...sources.keys()].sort(), "Every generated source must be parsed.");
    return result;
  } finally {
    if (dirname(root) !== temporaryDirectory) throw new Error("Refusing to clean a path outside the temporary directory.");
    await rm(root, { recursive: true, force: true });
  }
}
