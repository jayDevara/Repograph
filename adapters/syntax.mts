import { ts } from "ts-morph";

export function literal(node: ts.Node | undefined): string | null {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

export function hasDirective(statements: ts.NodeArray<ts.Statement>, directive: string): boolean {
  for (const statement of statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === directive) return true;
  }
  return false;
}

export function contains(node: ts.Node, predicate: (node: ts.Node) => boolean): boolean {
  return predicate(node) || ts.forEachChild(node, (child) => contains(child, predicate) || undefined) === true;
}

export function exportedFunctions(source: ts.SourceFile): Set<string> {
  const functions = new Set<string>();
  const exported = new Set<string>();
  for (const statement of source.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    const direct = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(statement) && statement.body && statement.name) {
      functions.add(statement.name.text);
      if (direct) exported.add(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer &&
          (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))) {
          functions.add(declaration.name.text);
          if (direct) exported.add(declaration.name.text);
        }
      }
    }
  }
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && !statement.moduleSpecifier &&
      statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly && functions.has((element.propertyName ?? element.name).text)) exported.add(element.name.text);
      }
    }
  }
  return exported;
}

export function hasDefaultExport(source: ts.SourceFile): boolean {
  return source.statements.some((statement) =>
    (ts.isExportAssignment(statement) && !statement.isExportEquals) ||
    (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) ||
    (ts.isExportDeclaration(statement) && !statement.isTypeOnly && !!statement.exportClause && ts.isNamedExports(statement.exportClause) &&
      statement.exportClause.elements.some((element) => !element.isTypeOnly && element.name.text === "default")));
}

export function configurationFile(path: string): boolean {
  return /(^|\/)([^/]+\.)?config\.[cm]?[jt]s$/.test(path);
}
