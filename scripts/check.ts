import { readdir, readFile } from 'node:fs/promises';

for (const file of await readdir('app', { recursive: true })) {
  if (file === 'components/ui.tsx' || !/\.(?:ts|tsx)$/.test(file)) continue;
  const source = await readFile('app/' + file, 'utf8');
  if (/<(?:select|datalist)\b/.test(source))
    throw new Error(file + ': use the shared VisaCompass picker.');
}

// Keep the API's architecture enforceable alongside its TypeScript checks.
const ts = await import('typescript');
for (const file of await readdir('app/routes/api', { recursive: true })) {
  if (!file.endsWith('.ts')) continue;
  const source = await readFile('app/routes/api/' + file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const inspect = (node: import('typescript').Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword)
      throw new Error(file + ': define the API type instead of using any.');
    if (
      ts.isTaggedTemplateExpression(node) &&
      node.tag.getText(tree) === 'sql' &&
      /\b(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(
        ts.isNoSubstitutionTemplateLiteral(node.template)
          ? node.template.text
          : [
              node.template.head.text,
              ...node.template.templateSpans.map((span) => span.literal.text),
            ].join(' '),
      )
    )
      throw new Error(
        file + ': build database operations and subqueries with Drizzle entities.',
      );
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'body' &&
      file.includes('/functions/')
    )
      throw new Error(file + ': parse endpoint payloads with a schema.');
    ts.forEachChild(node, inspect);
  };
  inspect(tree);
  if (!file.includes('/functions/') || file.endsWith('/index.ts')) continue;
  const stem = file.slice(file.lastIndexOf('/') + 1, -3);
  const expected = stem.replace(/-([a-z])/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
  const exported = tree.statements.some((statement) => {
    if (
      !ts.canHaveModifiers(statement) ||
      !ts
        .getModifiers(statement)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    )
      return false;
    if (ts.isFunctionDeclaration(statement)) return statement.name?.text === expected;
    return (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(
        (declaration) =>
          ts.isIdentifier(declaration.name) && declaration.name.text === expected,
      )
    );
  });
  if (!exported) throw new Error(file + ': export the endpoint as ' + expected + '.');
}
