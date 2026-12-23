import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { loadEnvironment, repositoryRoot } from "./environment.mts";

// No configuration-dependent modules are evaluated before Next's env loader.
loadEnvironment();
const [command, ...args] = process.argv.slice(2);
try {
  if (command === "prepare") {
    if (args.length > 1) throw new Error("Usage: eval prepare [output-directory]");
    const { prepare } = await import("../eval/prepare.mts");
    await prepare(resolve(args[0] ?? resolve(repositoryRoot, "eval/data")));
  } else {
    const { dispatch } = await import("../eval/commands.mts");
    await dispatch(command, args);
  }
} catch (error) {
  const result = { status: "not_ready", command, error: error instanceof Error ? error.message : String(error) };
  const reports = resolve(repositoryRoot, "eval/reports"); await mkdir(reports, { recursive: true });
  const filename = resolve(reports, `not-ready-${Date.now()}.json`);
  await writeFile(filename, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.error(JSON.stringify({ ...result, report: filename }));
  process.exitCode = 1;
}
