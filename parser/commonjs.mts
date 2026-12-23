import { ts } from "ts-morph";

/** A local binding with this spelling is not a CommonJS global. */
export function commonJsGlobal(node: ts.Node, name: string, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node) || node.text !== name) return false;
  // getSymbolAtLocation on `exports.x` can return the exported property, even
  // when `exports` is a parameter. Resolve the lexical name instead and ignore
  // the compiler's synthetic CommonJS globals (source-file/identifier declarations).
  const declarations = checker.resolveName(name, node, ts.SymbolFlags.Value, false)?.declarations ?? [];
  return !declarations.some((declaration) => (
    ts.isVariableDeclaration(declaration) || ts.isParameter(declaration) || ts.isBindingElement(declaration) ||
    ts.isFunctionDeclaration(declaration) || ts.isFunctionExpression(declaration) ||
    ts.isClassDeclaration(declaration) || ts.isClassExpression(declaration) ||
    ts.isImportClause(declaration) || ts.isImportSpecifier(declaration) || ts.isNamespaceImport(declaration) ||
    ts.isImportEqualsDeclaration(declaration) || ts.isEnumDeclaration(declaration) || ts.isModuleDeclaration(declaration)
  ) && !declaration.getSourceFile().isDeclarationFile && !(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient));
}

function property(node: ts.Node): { object: ts.Expression; name: string } | null {
  if (ts.isPropertyAccessExpression(node)) return { object: node.expression, name: node.name.text };
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) {
    return { object: node.expression, name: node.argumentExpression.text };
  }
  return null;
}

function moduleExports(node: ts.Node, checker: ts.TypeChecker): boolean {
  const member = property(node);
  return member?.name === "exports" && commonJsGlobal(member.object, "module", checker);
}

/** Only names written explicitly in assignments; never evaluate export values. */
export function collectCommonJsExports(node: ts.Node, checker: ts.TypeChecker, names: Set<string>): void {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
  if (moduleExports(node.left, checker)) {
    // CommonJS can export a single value, including an unnamed function or object.
    names.add("default");
    if (ts.isObjectLiteralExpression(node.right)) {
      for (const member of node.right.properties) {
        if (!member.name) continue;
        const name = ts.isComputedPropertyName(member.name) ? member.name.expression : member.name;
        if (ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ||
          (!ts.isComputedPropertyName(member.name) && ts.isIdentifier(name))) names.add(name.text);
      }
    }
    return;
  }
  const member = property(node.left);
  if (member && (commonJsGlobal(member.object, "exports", checker) || moduleExports(member.object, checker))) {
    names.add(member.name);
  }
}
