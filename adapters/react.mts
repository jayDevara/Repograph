import { posix } from "node:path";
import { ts } from "ts-morph";
import type { AdapterFile, RepositoryAdapter } from "../parser/adapter.mts";
import { configurationFile, contains } from "./syntax.mts";

export function reactRole(file: AdapterFile, source: ts.SourceFile): string {
  if (configurationFile(file.path)) return "configuration";
  if (/^use[A-Z].*\.[cm]?[jt]sx?$/.test(posix.basename(file.path))) return "hook";
  if (contains(source, (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))) return "component";
  return file.language;
}

export const reactAdapter: RepositoryAdapter = {
  name: "react",
  moduleForFile: (file) => posix.dirname(file.path),
  inspectFile: (file, source) => ({ role: reactRole(file, source), routes: [] }),
};
