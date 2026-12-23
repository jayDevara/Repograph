import { posix } from "node:path";
import { ts } from "ts-morph";
import type { RepositoryAdapter } from "../parser/adapter.mts";
import type { Route } from "../parser/types.mts";
import { reactRole } from "./react.mts";
import { contains, exportedFunctions, hasDefaultExport, hasDirective, literal } from "./syntax.mts";

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function routePath(segments: readonly string[], app: boolean): string | null {
  const parts: string[] = [];
  for (const segment of segments) {
    // Interception needs navigation context; private directories are not routes.
    if (app && (segment.startsWith("_") || /^\(\./.test(segment))) return null;
    if (app && (/^\([^()]+\)$/.test(segment) || segment.startsWith("@"))) continue;
    if (segment.includes("[") && !/^(\[[^\[\]/]+\]|\[\.\.\.[^\[\]/]+\]|\[\[\.\.\.[^\[\]/]+\]\])$/.test(segment)) return null;
    try { parts.push(decodeURIComponent(segment)); } catch { return null; }
  }
  return `/${parts.join("/")}`;
}

function configObject(source: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
  // Executable setup can mutate configuration after its literal declaration.
  if (source.statements.some((statement) => !ts.isImportDeclaration(statement) && !ts.isVariableStatement(statement) && !ts.isExportAssignment(statement) && !ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement))) return;
  const assignment = source.statements.find(ts.isExportAssignment);
  if (!assignment) return;
  if (ts.isObjectLiteralExpression(assignment.expression)) return assignment.expression;
  if (!ts.isIdentifier(assignment.expression)) return;
  const name = assignment.expression.text;
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer)) return declaration.initializer;
    }
  }
}

export function createNextAdapter(roots: readonly string[], directories: readonly string[]): RepositoryAdapter {
  const prefixes = roots.map((root) => root === "." ? "" : `${root}/`).sort((a, b) => b.length - a.length);
  const settings = new Map(prefixes.map((prefix) => [prefix, { basePath: "", exact: true }]));
  return {
    name: "nextjs",
    moduleForFile: (file) => posix.dirname(file.path),
    inspectFile(file, source) {
      const prefix = prefixes.find((entry) => file.path.startsWith(entry));
      const fallback = { role: reactRole(file, source), routes: [] };
      if (prefix === undefined) return fallback;
      const local = file.path.slice(prefix.length);
      const setting = settings.get(prefix);
      if (!setting) throw new Error("Missing adapter settings.");
      if (/^next\.config\.[cm]?[jt]s$/.test(local)) {
        const object = configObject(source);
        setting.exact = !!object;
        for (const property of object?.properties ?? []) {
          if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) { setting.exact = false; continue; }
          const key = property.name.getText(source).replace(/^['"]|['"]$/g, "");
          if (["i18n", "pageExtensions"].includes(key)) setting.exact = false;
          if (key === "basePath") {
            const value = literal(property.initializer);
            if (value === null || (value !== "" && (!value.startsWith("/") || value.endsWith("/")))) setting.exact = false;
            else setting.basePath = value;
          }
        }
      }
      const appRoot = directories.includes(`${prefix}app`) ? "app/" : "src/app/";
      const pagesRoot = directories.includes(`${prefix}pages`) ? "pages/" : "src/pages/";
      const app = local.startsWith(appRoot);
      const pages = local.startsWith(pagesRoot);
      if ((app || pages) && /\.(tsx?|jsx?)$/.test(local)) {
        const remainder = local.slice((app ? appRoot : pagesRoot).length).replace(/\.(tsx?|jsx?)$/, "");
        const segments = remainder.split("/");
        const name = segments.at(-1);
        if (app && (name === "page" || name === "route" || name === "layout")) {
          const pattern = routePath(segments.slice(0, -1), true);
          if (pattern !== null) {
            if (name === "page") return { role: "page", routes: hasDefaultExport(source) ? [{ file: file.path, method: "GET", path: pattern }] : [] };
            if (name === "route") return { role: "api", routes: [...exportedFunctions(source)].filter((method) => methods.has(method)).map((method) => ({ file: file.path, method, path: pattern })) };
            return { role: "layout", routes: [] };
          }
        }
        if (pages) {
          if (segments[0] === "api") return { role: "api", routes: [] }; // A default handler alone says nothing about its accepted methods.
          if (segments.length === 1 && ["_app", "_document"].includes(name ?? "")) return { role: "layout", routes: [] };
          if (segments.length === 1 && name === "_error") return fallback;
          const pattern = routePath(name === "index" ? segments.slice(0, -1) : segments, false);
          return { role: "page", routes: pattern !== null && hasDefaultExport(source) ? [{ file: file.path, method: "GET", path: pattern }] : [] };
        }
      }
      if (hasDirective(source.statements, "use server") || contains(source, (node) => ts.isBlock(node) && hasDirective(node.statements, "use server"))) return { role: "server-action", routes: [] };
      return fallback;
    },
    finishRoutes(routes, incomplete) {
      if (incomplete) return [];
      return routes.flatMap((route): Route[] => {
        const prefix = prefixes.find((entry) => route.file.startsWith(entry));
        const setting = prefix === undefined ? undefined : settings.get(prefix);
        return setting?.exact ? [{ ...route, path: route.path === "/" && setting.basePath ? setting.basePath : `${setting.basePath}${route.path}` }] : [];
      });
    },
  };
}
