// Every English text that tr() can be asked for: tr('…') in the code, plus the
// tables and shared game texts that are wrapped where they are shown.
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.ts') ? [`${d}/${e.name}`] : []);
const TABLES: Record<string, RegExp> = {
  'src/core/palette.ts': /^(name|label|desc|note)$/, 'src/game/ai.ts': /^name$/, 'src/game/mutators.ts': /^(name|desc)$/,
  'src/game/rivals.ts': /^(title|desc|label|value)$/, 'src/progression/cosmetics.ts': /^(name|theme|puck|mallet|trail|goal|avatar)$/,
  'src/progression/profile.ts': /^(name|desc)$/,
};
const isLower = (s: string) => /^[a-z0-9_#-]*$/.test(s);

export function textKeys(): string[] {
  const keys = new Set<string>();
  const text = (x: ts.Node): string | null => {
    if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)) return x.text;
    if (ts.isTemplateExpression(x)) return x.head.text + x.templateSpans.map((p, i) => `{${i}}${p.literal.text}`).join('');
    return null;
  };
  const add = (x: ts.Node) => {
    const s = text(x);
    if (s !== null) { if (/[A-Za-z]/.test(s) && !isLower(s)) keys.add(s); } else ts.forEachChild(x, add);
  };
  for (const f of [...files('src'), ...files('shared')]) {
    if (/core\/(text|locales|i18n)/.test(f)) continue;
    const src = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
    (function visit(x: ts.Node) {
      if (ts.isCallExpression(x)) {
        const fn = x.expression.getText(), a = x.arguments;
        if (fn === 'tr' && a[0] && text(a[0]) !== null) keys.add(text(a[0])!);
        if (fn === 'this.award' && a[1]) add(a[1]);
        if (fn === 'this.finish' && a[1]) add(a[1]);
      }
      if (ts.isPropertyAssignment(x) && TABLES[f]?.test(x.name.getText())) add(x.initializer);
      if (ts.isVariableDeclaration(x) && /^(SHORT|WEEKDAY|ROUND_NAME)$/.test(x.name.getText())) add(x.initializer!);
      if (ts.isFunctionDeclaration(x) && x.name?.text === 'objectiveText') ts.forEachChild(x, (c) => (function ret(n: ts.Node) {
        if (ts.isReturnStatement(n) && n.expression) add(n.expression); else ts.forEachChild(n, ret);
      })(c));
      ts.forEachChild(x, visit);
    })(src);
  }
  return [...keys];
}
if (process.argv[1]?.endsWith('text-keys.ts')) console.log(JSON.stringify(textKeys(), null, 1));
