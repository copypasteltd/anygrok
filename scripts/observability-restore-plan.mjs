import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, sep, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_JSON = 1024 * 1024;
const MAX_STATE = 64 * 1024 * 1024;
const MAX_ARTIFACT = 64 * 1024 * 1024;
const MAX_TOTAL = 128 * 1024 * 1024;
function check(condition, code) { if (!condition) throw new Error(code); }
function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
async function boundedRead(path, maximum) {
    const before = await stat(path); check(before.isFile() && before.size <= maximum, 'RESTORE_INPUT_LIMIT');
    const bytes = await readFile(path); const after = await stat(path);
    check(bytes.byteLength <= maximum && before.size === after.size && before.mtimeMs === after.mtimeMs && before.ino === after.ino, 'RESTORE_INPUT_CHANGED');
    return bytes;
}
async function json(path, maximum) { return JSON.parse((await boundedRead(path, maximum)).toString('utf8')); }
function inside(root, file) { const name = relative(root, file); return name !== '' && !isAbsolute(name) && !name.startsWith('..' + sep) && name !== '..' && !resolve(file).startsWith('\\'); }
/** Only reads selected local archive bytes. No DB, native endpoint, restore command, keys, writes or network. */
export async function inspectRestorePlan({ manifestPath, statePath, artifactIndexPath, artifactRoot }) {
    check([manifestPath, statePath, artifactIndexPath, artifactRoot].every(p => typeof p === 'string' && p.length > 0), 'RESTORE_ARGUMENTS_REQUIRED');
    const root = await realpath(artifactRoot), manifest = await json(manifestPath, MAX_JSON), suppliedState = await json(statePath, MAX_STATE), index = await json(artifactIndexPath, MAX_JSON);
    check(plain(manifest) && plain(suppliedState) && Array.isArray(index) && index.length <= 100, 'RESTORE_INPUT_INVALID');
    const seen = new Set(); let total = 0; const artifacts = [];
    for (const item of index) {
        check(plain(item) && Object.keys(item).sort().join(',') === 'artifactId,file,lsn,snapshotId,version', 'RESTORE_ARTIFACT_INDEX_INVALID');
        check(typeof item.artifactId === 'string' && !seen.has(item.artifactId) && typeof item.file === 'string' && item.file.length > 0 && typeof item.snapshotId === 'string' && typeof item.version === 'string' && (item.lsn === null || typeof item.lsn === 'string'), 'RESTORE_ARTIFACT_INDEX_INVALID');
        seen.add(item.artifactId);
        check(!isAbsolute(item.file), 'RESTORE_ARTIFACT_OUTSIDE_ROOT');
        const path = await realpath(resolve(root, item.file)); check(inside(root, path), 'RESTORE_ARTIFACT_OUTSIDE_ROOT');
        const bytes = await boundedRead(path, MAX_ARTIFACT); total += bytes.byteLength; check(total <= MAX_TOTAL, 'RESTORE_INPUT_LIMIT');
        artifacts.push({ artifactId: item.artifactId, bytes, snapshotId: item.snapshotId, lsn: item.lsn, version: item.version });
    }
    const { verifyRestoreArtifacts } = await import('../packages/db/src/backup.ts');
    const { upgradePlatformState } = await import('../packages/domain/src/state-upgrade.ts');
    const state = upgradePlatformState(suppliedState);
    let result;
    try { result = verifyRestoreArtifacts(manifest, artifacts, state); }
    catch { return { mode: 'read_only', restoration_attempted: false, status: 'held', byte_checks: 'invalid_or_unverified', issues: ['RESTORE_MANIFEST_OR_STATE_INVALID'], externalChecksPending: ['AUTHORIZED_RESTORE_DRILL', 'INDEPENDENT_BACKUP_AUTHORITY'] }; }
    return { mode: 'read_only', restoration_attempted: false, status: result.status, artifact_count: artifacts.length, bytes_checked: total,
        byte_checks: result.issues.length ? 'mismatch_or_incomplete' : 'matched_selected_local_artifacts', metadata_authority: 'caller_declared_not_independently_authenticated',
        issues: result.issues.map(issue => issue.split(':')[0]), externalChecksPending: [...result.externalChecksPending, 'ENCRYPTION_KEY_CUSTODY_AND_RESTORE_AUTHORIZATION', 'RETENTION_AND_DELETE_APPROVAL'] };
}
export function parseRestoreArguments(argv) {
    const fields = new Map([['--manifest', 'manifestPath'], ['--state', 'statePath'], ['--artifact-index', 'artifactIndexPath'], ['--artifact-root', 'artifactRoot']]), output = {};
    for (let i = 0; i < argv.length; i++) { const key = fields.get(argv[i]); check(key && typeof argv[i + 1] === 'string' && !argv[i + 1].startsWith('--') && output[key] === undefined, 'RESTORE_ARGUMENT_INVALID'); output[key] = argv[++i]; }
    check(Object.keys(output).length === fields.size, 'RESTORE_ARGUMENTS_REQUIRED'); return output;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try { const result = await inspectRestorePlan(parseRestoreArguments(process.argv.slice(2))); console.log(JSON.stringify(result, null, 2)); process.exitCode = result.status === 'held' ? 2 : 0; }
    catch { console.log(JSON.stringify({ mode: 'read_only', restoration_attempted: false, status: 'held', issues: ['RESTORE_INPUT_REJECTED'], externalChecksPending: ['AUTHORIZED_RESTORE_DRILL'] })); process.exitCode = 2; }
}
