import { createHash } from 'node:crypto';
import { readFile, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const explicitParser = process.env.ANYGROK_ARCHIVE_TYPESCRIPT_PATH;
if (explicitParser !== undefined && (!path.isAbsolute(explicitParser) || !process.argv.includes('--verify-extracted'))) throw new Error('Explicit archive parser is permitted only for extracted-source verification');
if (explicitParser !== undefined && (!(await lstat(explicitParser)).isFile() || (await lstat(explicitParser)).isSymbolicLink())) throw new Error('Explicit archive parser must be a regular file');
let ts;
try { const loaded = await import(explicitParser === undefined ? 'typescript' : pathToFileURL(explicitParser).href); ts = loaded.default ?? loaded; } catch { throw new Error('TypeScript5.9.3 parser required: install locked dependencies, or explicitly supply ANYGROK_ARCHIVE_TYPESCRIPT_PATH for --verify-extracted'); }
if (ts.version !== '5.9.3') throw new Error('Archive inventory requires exact TypeScript5.9.3');
export const parserEvidence = Object.freeze({version:ts.version,source:explicitParser===undefined?'resolved_dependencies':'explicit_external_parser',execution:'static_AST_only'});

export const REQUIRED_TESTS = Object.freeze([
  'tests/integration/api.test.ts',
  'tests/integration/webauthn.test.ts',
  'tests/e2e/console.spec.ts',
]);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function safeRelative(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.includes(':') || value.includes('\0') || value.startsWith('/')) throw new Error('Unsafe source path');
  const parts = value.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new Error('Unsafe source path');
  return value;
}
export async function readRegular(root, relative) {
  safeRelative(relative);
  const canonicalRoot = await realpath(root);
  let cursor = canonicalRoot;
  for (const part of relative.split('/')) {
    cursor = path.join(cursor, part);
    if ((await lstat(cursor)).isSymbolicLink()) throw new Error('Symlink source refused: ' + relative);
  }
  const actual = await realpath(cursor);
  if (path.relative(canonicalRoot, actual).startsWith('..') || path.isAbsolute(path.relative(canonicalRoot, actual)) || !(await lstat(actual)).isFile()) throw new Error('Invalid regular source: ' + relative);
  return readFile(actual);
}
export function testRunner(file) {
  if (/^tests\/e2e\/.*\.spec\.[cm]?[jt]sx?$/.test(file)) return 'playwright';
  if (/^(?:packages|apps|tests\/integration)\/.*\.test\.tsx?$/.test(file)) return 'vitest';
  if (/^(?:scripts|packages)\/.*\.(?:test|spec)\.[cm]?[jt]s$/.test(file)) return 'node:test';
  return null;
}
export function declaredCases(file, source) {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : file.endsWith('ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  if (parsed.parseDiagnostics.length) throw new Error('Test syntax is invalid: ' + file);
  const names = new Set();
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !['vitest', '@playwright/test', 'node:test'].includes(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (statement.moduleSpecifier.text === 'node:test' && statement.importClause?.name) names.add(statement.importClause.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) if (['it', 'test'].includes((element.propertyName ?? element.name).text)) names.add(element.name.text);
  }
  let count = 0;
  const modifiers = new Set(['only','skip','todo','fails','concurrent','sequential','each','for','skipIf','runIf']);
  const isTest = expression => ts.isIdentifier(expression) ? names.has(expression.text) : ts.isPropertyAccessExpression(expression) ? modifiers.has(expression.name.text) && isTest(expression.expression) : ts.isCallExpression(expression) ? isTest(expression.expression) : false;
  const walk = node => {
    if (ts.isCallExpression(node) && isTest(node.expression) && node.arguments.length >= 1 && (ts.isStringLiteralLike(node.arguments[0]) || ts.isTemplateExpression(node.arguments[0]))) count++;
    ts.forEachChild(node, walk);
  };
  walk(parsed);
  return count;
}
export async function testInventory(root, files) {
  const suites = [];
  for (const file of files) {
    const runner = testRunner(file);
    if (!runner) continue;
    const bytes = await readRegular(root, file);
    suites.push({ path: file, runner, sha256: sha256(bytes), declaredCases: declaredCases(file, bytes.toString('utf8')) });
  }
  suites.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  return { semantics: 'AST static declaration calls; parameterized/loop/generated expansion and execution results are not claimed', requiredTests: [...REQUIRED_TESTS], fileCount: suites.length, declaredCases: suites.reduce((sum, suite) => sum + suite.declaredCases, 0), suites };
}
