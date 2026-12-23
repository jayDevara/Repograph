import { posix } from "node:path";
import { ts } from "ts-morph";
import type { RepositoryAdapter } from "../parser/adapter.mts";
import type { Route } from "../parser/types.mts";
import { configurationFile, literal } from "./syntax.mts";

const verbs: Readonly<Record<string, string>> = { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", Head: "HEAD", Options: "OPTIONS", All: "ALL" };
const suffixes = ["controller", "service", "module", "entity", "dto", "guard", "interceptor", "pipe", "middleware", "filter"];

function paths(node: ts.Expression | undefined): string[] | null {
  if (!node) return [""];
  const value = literal(node);
  if (value !== null) return [value];
  if (!ts.isArrayLiteralExpression(node)) return null;
  const values = node.elements.map(literal);
  return values.every((value): value is string => value !== null) ? values : null;
}

function joinPath(...parts: string[]): string {
  return `/${parts.map((part) => part.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/")}`;
}

export function createNestAdapter(): RepositoryAdapter {
  let exact = true;
  let prefix = "";
  let prefixCount = 0;
  return {
    name: "nestjs",
    moduleForFile: (file) => posix.dirname(file.path),
    inspectFile(file, source) {
      const bindings = new Map<string, string>();
      const namespaces = new Set<string>();
      const routers = new Set<string>();
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly) continue;
        const imports = statement.importClause?.namedBindings;
        if (statement.moduleSpecifier.text === "@nestjs/common" && imports) {
          if (ts.isNamespaceImport(imports)) namespaces.add(imports.name.text);
          else for (const element of imports.elements) if (!element.isTypeOnly) bindings.set(element.name.text, (element.propertyName ?? element.name).text);
        }
        if (statement.moduleSpecifier.text === "@nestjs/core" && imports) {
          if (ts.isNamespaceImport(imports)) routers.add(`${imports.name.text}.RouterModule`);
          else for (const element of imports.elements) if ((element.propertyName ?? element.name).text === "RouterModule") routers.add(element.name.text);
        }
      }
      function imported(expression: ts.Expression): string | undefined {
        if (ts.isIdentifier(expression)) return bindings.get(expression.text);
        if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && namespaces.has(expression.expression.text)) return expression.name.text;
      }
      function decorators(node: ts.Node) {
        return (ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : []).flatMap((decorator) => {
          if (!ts.isCallExpression(decorator.expression)) return [];
          const name = imported(decorator.expression.expression);
          return name ? [{ name, arguments: decorator.expression.arguments }] : [];
        });
      }
      function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && (ts.isPropertyAccessExpression(node.expression) || ts.isElementAccessExpression(node.expression))) {
          const name = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : literal(node.expression.argumentExpression);
          if (name === "setGlobalPrefix") {
            const value = literal(node.arguments[0]);
            if (++prefixCount > 1 || node.arguments.length !== 1 || value === null) exact = false;
            else prefix = value;
          }
          if (name === "enableVersioning" || (name === "register" && routers.has(node.expression.expression.getText(source)))) exact = false;
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
      const routes: Route[] = [];
      for (const declaration of source.statements.filter(ts.isClassDeclaration)) {
        if (declaration.heritageClauses?.length) continue;
        const controllers = decorators(declaration).filter((entry) => entry.name === "Controller");
        if (controllers.length !== 1) continue;
        const controller = controllers[0];
        if (controller.arguments.length > 1) continue;
        let argument: ts.Expression | undefined = controller.arguments[0];
        if (argument && ts.isObjectLiteralExpression(argument)) {
          // Host and version constraints do not fit this method/path table.
          if (argument.properties.some((property) => !ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name) || property.name.getText(source).replace(/^['"]|['"]$/g, "") !== "path")) continue;
          const property = argument.properties[0];
          argument = property && ts.isPropertyAssignment(property) ? property.initializer : undefined;
        }
        const controllerPaths = paths(argument);
        if (controllerPaths === null) continue;
        for (const member of declaration.members) {
          if (!ts.isMethodDeclaration(member) || !member.body) continue;
          const annotations = decorators(member);
          if (annotations.some((entry) => entry.name === "Version")) continue;
          const mappings = annotations.filter((entry) => verbs[entry.name]);
          if (mappings.length !== 1 || mappings[0].arguments.length > 1) continue;
          const methodPaths = paths(mappings[0].arguments[0]);
          if (methodPaths === null) continue;
          for (const controllerPath of controllerPaths) for (const methodPath of methodPaths) routes.push({ file: file.path, method: verbs[mappings[0].name], path: joinPath(controllerPath, methodPath) });
        }
      }
      const name = posix.basename(file.path).replace(/\.[cm]?[jt]s$/, "");
      const role = suffixes.find((suffix) => name.endsWith(`.${suffix}`)) ?? (configurationFile(file.path) ? "configuration" : file.language);
      return { role, routes };
    },
    finishRoutes: (routes, incomplete) => exact && !incomplete ? routes.map((route) => ({ ...route, path: joinPath(prefix, route.path) })) : [],
  };
}
