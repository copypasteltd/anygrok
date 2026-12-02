import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { SOURCE_FILES } from '../eslint.config.mjs';
import { checkBoundaries } from './check-boundaries.mjs';
import { checkSources } from './verify-lock.mjs';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const configFile = fileURLToPath(new URL('../eslint.config.mjs', import.meta.url));
const slash = value => value.replaceAll('\\', '/');

export function createSourceESLint(root = repoRoot) {
  return new ESLint({
    cwd: path.resolve(root),
    overrideConfigFile: configFile,
    fix: false,
    cache: false,
    errorOnUnmatchedPattern: true,
  });
}

// All gates are read-only. Supplemental findings are kept separate because the
// legacy AST pass also contains lexical boundary checks and may overlap.
export async function lintSource(root = repoRoot) {
  root = path.resolve(root);
  const eslint = createSourceESLint(root);
  const results = await eslint.lintFiles(SOURCE_FILES);
  const eslintFindings = results.flatMap(result => result.messages.map(message => ({
    gate: 'eslint',
    file: slash(path.relative(root, result.filePath)),
    line: message.line ?? 1,
    column: message.column ?? 1,
    rule: message.ruleId ?? (message.fatal ? 'ESLINT_PARSE_ERROR' : 'ESLINT_CONFIG'),
    severity: message.severity === 2 ? 'error' : 'warning',
    fatal: message.fatal === true,
    detail: message.message,
  })));
  const boundary = await checkBoundaries(root);
  const ast = await checkSources(root);
  const findings = [
    ...eslintFindings,
    ...boundary.findings.map(item => ({ gate: 'boundaries', severity: 'error', ...item })),
    ...ast.findings.map(item => ({ gate: 'ast-source', severity: 'error', ...item })),
  ];
  const errorCount = results.reduce((total, result) => total + result.errorCount, 0);
  const warningCount = results.reduce((total, result) => total + result.warningCount, 0);
  const supplementalCount = boundary.findings.length + ast.findings.length;
  return {
    schema_version: 'anygrok.source-lint.v1',
    status: errorCount || warningCount || supplementalCount ? 'FAIL' : 'PASS',
    files_linted: results.length,
    error_count: errorCount,
    warning_count: warningCount,
    supplemental_finding_count: supplementalCount,
    gates: {
      eslint: { version: ESLint.version, status: errorCount || warningCount ? 'FAIL' : 'PASS', files: results.length, errors: errorCount, warnings: warningCount, fatal_errors: results.reduce((total, result) => total + result.fatalErrorCount, 0) },
      boundaries: { status: boundary.findings.length ? 'FAIL' : 'PASS', files: boundary.files_scanned, findings: boundary.findings.length },
      ast_source: { status: ast.findings.length ? 'FAIL' : 'PASS', files: ast.files, findings: ast.findings.length, scope: ast.scope },
    },
    findings,
    limitations: [
      'ESLint syntax and correctness checks are not TypeScript type checking or a complete security audit.',
      'Boundary and legacy AST/source gates retain their original scope; overlapping findings are not unique defects.',
      'No source fixes, installs, builds, services or network requests are performed.',
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 2) throw new Error('Usage: node scripts/lint-source.mjs');
    const result = await lintSource();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'PASS' ? 0 : 1;
  } catch (error) {
    console.error(JSON.stringify({ schema_version: 'anygrok.source-lint.v1', status: 'ERROR', code: 'LINT_SOURCE_FAILED', detail: error.message }));
    process.exitCode = 2;
  }
}
