import { loadEnvironment } from "./environment.mts";

loadEnvironment();
const script = process.argv[2];
const allowed = ["first-agent", "analyse", "cleanup-failed-analyses", "check-failure-cleanup", "check-cleanup-races", "check-realtime", "check-explain-db"];
if (!script || !allowed.includes(script)) throw new Error("Unknown environment-bootstrapped script.");
process.argv.splice(2, 1);
await import(new URL(`./${script}.mts`, import.meta.url).href);
