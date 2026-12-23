import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Project, ts } from "ts-morph";
import { detectAdapter } from "../adapters/index.mts";
import type { RepositoryAdapter } from "./adapter.mts";
import { collectCommonJsExports, commonJsGlobal } from "./commonjs.mts";
import { calculateCoverage } from "./coverage.mts";
import { calculateFanCounts, deduplicateEdges } from "./graph.mts";
import { createResolver, errorMessage } from "./resolve.mts";
import type { Edge, FileRole, ImportOutcome, ImportSite, ParsedFile, ParseResult, Route } from "./types.mts";
import { walkRepository } from "./walk.mts";

export type { ParseResult, ParsedFile, Edge, ImportOutcome } from "./types.mts";
export type { RepositoryAdapter } from "./adapter.mts";

/** Empty files have zero lines; a final newline doesn't add an empty line. */
function countLines(text: string): number {
  if (!text) return 0;
  const lines = text.split(/\r\n|\r|\n/);
  return /[\r\n]$/.test(text) ? lines.length - 1 : lines.length;
}

export async function parseRepository(
  directory: string,
  selectedAdapter?: RepositoryAdapter,
): Promise<ParseResult> {
  const inventory = await walkRepository(directory);
  const { root, skippedFiles } = inventory;
  const adapter = selectedAdapter ?? await detectAdapter(root, inventory.packageFiles, inventory.directories);
  const files: ParsedFile[] = [];
  const roles: FileRole[] = [];
  const routeCandidates: Route[] = [];
  const sites: ImportSite[] = [];
  const unsupported: ImportOutcome[] = [];
  const parsedPaths = new Set<string>();
  const resolver = createResolver(root, inventory.configurationFiles, inventory.packageFiles, parsedPaths, skippedFiles);
  const project = new Project({
    useInMemoryFileSystem: true,
    skipFileDependencyResolution: true,
    compilerOptions: { allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest, jsx: ts.JsxEmit.Preserve },
  });

  for (const entry of inventory.sources) {
    let contents: Buffer;
    try {
      contents = await readFile(entry.absolutePath);
    } catch (error) {
      skippedFiles.push({ path: entry.path, reason: "read-error", detail: errorMessage(error) });
      continue;
    }
    const text = contents.toString("utf8");
    const source = project.createSourceFile(`/repository/${entry.path}`, text);
    try {
      const diagnostics = project.getProgram().getSyntacticDiagnostics(source);
      if (diagnostics.length) {
        skippedFiles.push({
          path: entry.path,
          reason: "syntax-error",
          detail: diagnostics.map((diagnostic) => {
            const message = ts.flattenDiagnosticMessageText(diagnostic.compilerObject.messageText, "\n");
            return `Line ${diagnostic.getLineNumber() ?? 1}: ${message}`;
          }).join("; "),
        });
        continue;
      }
      const modulePath = adapter.moduleForFile({ path: entry.path, language: entry.language });
      if (!modulePath) throw new Error(`Adapter returned no module for ${entry.path}`);
      const commonJsExports = new Set<string>();
      const parsedFile: ParsedFile = {
        path: entry.path, module: modulePath, language: entry.language,
        lineCount: countLines(text), contentHash: createHash("sha256").update(contents).digest("hex"),
        fanIn: 0, fanOut: 0,
        commonJsExports: [],
      };
      files.push(parsedFile);
      parsedPaths.add(entry.path);
      const classification = adapter.inspectFile?.(entry, source.compilerNode);
      roles.push({ file: entry.path, role: classification?.role ?? entry.language });
      routeCandidates.push(...classification?.routes ?? []);
      const compilerOptions = resolver.compilerOptionsFor(entry.absolutePath);
      const syntax = source.compilerNode;
      syntax.impliedNodeFormat = ts.getImpliedNodeFormatForFile(entry.absolutePath, undefined, ts.sys, compilerOptions);
      function site(node: ts.Node, kind: ImportSite["kind"], literal?: ts.StringLiteralLike, typeOnly = false): ImportSite {
        const location = syntax.getLineAndCharacterOfPosition(node.getStart(syntax));
        const mode = literal ? ts.getModeForUsageLocation(syntax, literal, compilerOptions) : undefined;
        return { source: entry.path, kind, specifier: literal?.text ?? null, line: location.line + 1, column: location.character + 1, typeOnly,
          resolutionMode: mode === ts.ModuleKind.CommonJS ? "require" : mode === ts.ModuleKind.ESNext ? "import" : null };
      }
      function visit(node: ts.Node): void {
        if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
          const clause = node.importClause;
          const named = clause?.namedBindings;
          const typeOnly = clause?.isTypeOnly || (!clause?.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly));
          sites.push(site(node, "import", node.moduleSpecifier, Boolean(typeOnly)));
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
          const clause = node.exportClause;
          const typeOnly = node.isTypeOnly || (clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly));
          sites.push(site(node, "re-export", node.moduleSpecifier, Boolean(typeOnly)));
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const argument = node.arguments[0];
          const literal = argument && ts.isStringLiteralLike(argument) ? argument : undefined;
          const entry = site(node, "dynamic-import", literal);
          if (literal) sites.push(entry);
          else unsupported.push({ ...entry, status: "unresolved", reason: "non-literal-dynamic-import", detail: "Dynamic import's target is not a literal string; it cannot be recovered statically." });
        } else if (ts.isCallExpression(node) && !node.questionDotToken && commonJsGlobal(node.expression, "require", project.getTypeChecker().compilerObject)) {
          const argument = node.arguments[0];
          const literal = node.arguments.length === 1 && argument && ts.isStringLiteralLike(argument) ? argument : undefined;
          // Keep the existing edge kind so mixed import/require usage shares one edge.
          const entry = { ...site(node, "import", literal), resolutionMode: "require" as const };
          if (literal) sites.push(entry);
          else unsupported.push({ ...entry, status: "unresolved", reason: "non-literal-require", detail: "require() needs one literal string argument; its target cannot be recovered statically." });
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
          sites.push(site(node, "import", node.argument.literal, true));
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
          const expression = node.moduleReference.expression;
          unsupported.push({ ...site(node, "import", expression && ts.isStringLiteralLike(expression) ? expression : undefined), status: "unresolved", reason: "unsupported-import-equals", detail: "TypeScript import = require() is unsupported; no edge is inferred." });
        }
        if (ts.isBinaryExpression(node)) collectCommonJsExports(node, project.getTypeChecker().compilerObject, commonJsExports);
        ts.forEachChild(node, visit);
      }
      visit(syntax);
      parsedFile.commonJsExports = [...commonJsExports].sort();
    } finally {
      // One syntax tree at a time: dependencies are resolved separately, never loaded as nodes.
      source.forget();
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  skippedFiles.sort((a, b) => a.path.localeCompare(b.path));
  const imports = [...sites.map(resolver.resolveImport), ...unsupported].sort(
    (a, b) => a.source.localeCompare(b.source) || a.line - b.line || a.column - b.column,
  );
  const rawEdges: Edge[] = [];
  for (const entry of imports) {
    if (entry.status === "resolved") rawEdges.push({ source: entry.source, target: entry.target, kind: entry.kind });
  }
  const edges = deduplicateEdges(rawEdges);
  const incomplete = skippedFiles.some((file) => file.reason === "syntax-error" || file.reason === "read-error");
  const routes = [...new Map((adapter.finishRoutes?.(routeCandidates, incomplete) ?? routeCandidates)
    .map((route) => [JSON.stringify([route.file, route.method, route.path]), route])).values()]
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || a.file.localeCompare(b.file));
  const fanCounts = calculateFanCounts(files.map((file) => file.path), edges);
  for (const file of files) {
    const counts = fanCounts.get(file.path);
    if (!counts) throw new Error(`Missing fan counts for ${file.path}`);
    Object.assign(file, counts);
  }
  return {
    schemaVersion: 1, root, adapter: adapter.name, roles, routes, files, edges, imports, skippedFiles,
    configurationDiagnostics: resolver.diagnostics,
    coverage: calculateCoverage(files, skippedFiles, imports),
  };
}
