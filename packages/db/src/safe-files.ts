import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { StoreError, hasCode } from './errors.js';
import { windowsPermissions } from './windows-permissions.js';
function identity(a: Stats, b: Stats): boolean { return a.dev === b.dev && a.ino === b.ino; }
function checkOwnerAndMode(stat: Stats, directory: boolean): void {
    if (process.platform !== 'win32') {
        if (typeof process.getuid === 'function' && stat.uid !== process.getuid())
            throw new StoreError('UNSAFE_PERMISSIONS', 'Runtime files must belong to the current OS user.');
        if ((stat.mode & 0o077) !== 0)
            throw new StoreError('UNSAFE_PERMISSIONS', 'Runtime files require owner-only permissions (directory 0700, file 0600).');
    }
    if (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
        throw new StoreError('UNSAFE_PATH', 'Runtime target is not a single regular file or directory.');
}
function normalize(raw: string): string {
    if (!raw || raw.includes('\0') || raw.split(/[\\/]/).some(part => part === '..') || /^[\\/]{2}/.test(raw))
        throw new StoreError('UNSAFE_PATH', 'Empty, network, NUL or parent-traversal runtime paths are forbidden.');
    const absolute = path.resolve(raw);
    const parts = absolute.slice(path.parse(absolute).root.length).split(path.sep);
    if (parts.some(part => part.toLowerCase() === 'node_modules' || /[:\x00-\x1f]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))
        throw new StoreError('UNSAFE_PATH', 'Runtime paths contain an unsafe or reserved component.');
    return absolute;
}
async function walkDirectories(absolute: string, create: boolean): Promise<void> {
    let current = path.parse(absolute).root;
    for (const component of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
        current = path.join(current, component);
        let stat: Stats;
        try {
            stat = await lstat(current);
        }
        catch (error) {
            if (!create || !hasCode(error, 'ENOENT'))
                throw error;
            try {
                await mkdir(current, { mode: 0o700 });
                await windowsPermissions([current], true); // Only directories this operation created.
            }
            catch (mkdirError) {
                if (!hasCode(mkdirError, 'EEXIST'))
                    throw mkdirError;
            }
            stat = await lstat(current);
        }
        if (stat.isSymbolicLink() || !stat.isDirectory())
            throw new StoreError('UNSAFE_PATH', 'Symlink/reparse/non-directory runtime ancestors are forbidden.');
    }
    if (path.resolve(await realpath(absolute)).toLowerCase() !== path.resolve(absolute).toLowerCase())
        throw new StoreError('UNSAFE_PATH', 'Runtime root resolves through an alias or reparse point.');
}
/** Trusted, private local directory only; this is not an OS sandbox. */
export class SafeFiles {
    private constructor(readonly filePath: string, readonly rootPath: string) { }
    static async prepare(filePath: string, rootPath?: string): Promise<SafeFiles> {
        const target = normalize(filePath);
        const root = normalize(rootPath ?? path.dirname(target));
        const relative = path.relative(root, target);
        if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative) || root === path.parse(root).root || !target.endsWith('.runtimestate'))
            throw new StoreError('UNSAFE_PATH', 'Snapshot must be a .runtimestate file within a private non-root runtime directory.');
        await walkDirectories(root, true);
        checkOwnerAndMode(await lstat(root), true);
        await walkDirectories(path.dirname(target), true);
        checkOwnerAndMode(await lstat(path.dirname(target)), true);
        const files = new SafeFiles(target, root);
        const aclPaths = [root, path.dirname(target)];
        for (const candidate of [target]) {
            if (await files.check(candidate, true))
                aclPaths.push(candidate);
        }
        await windowsPermissions([...new Set(aclPaths)]);
        return files;
    }
    async verifyRoot(): Promise<void> {
        await walkDirectories(this.rootPath, false);
        checkOwnerAndMode(await lstat(this.rootPath), true);
        await walkDirectories(path.dirname(this.filePath), false);
        checkOwnerAndMode(await lstat(path.dirname(this.filePath)), true);
    }
    private assertTarget(target: string): void {
        if (path.dirname(target) !== path.dirname(this.filePath) || !path.basename(target).startsWith(path.basename(this.filePath)))
            throw new StoreError('UNSAFE_PATH', 'Internal storage path escaped its runtime directory.');
    }
    async check(target: string, missing = false): Promise<Stats | undefined> {
        this.assertTarget(target);
        await this.verifyRoot();
        try {
            const stat = await lstat(target);
            if (stat.isSymbolicLink())
                throw new StoreError('UNSAFE_PATH', 'Symlink runtime files are forbidden.');
            checkOwnerAndMode(stat, false);
            return stat;
        }
        catch (error) {
            if (missing && hasCode(error, 'ENOENT'))
                return undefined;
            throw error;
        }
    }
    async create(target: string): Promise<FileHandle> {
        await this.check(target, true);
        const handle = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
        try {
            checkOwnerAndMode(await handle.stat(), false);
            return handle;
        }
        catch (error) {
            await handle.close();
            throw error;
        }
    }
    async read(target: string, maxBytes: number, tolerateReplacement = false): Promise<{
        text: string;
        stat: Stats;
    } | undefined> {
        const before = await this.check(target, true);
        if (!before)
            return undefined;
        if (before.size > maxBytes)
            throw new StoreError('STATE_TOO_LARGE', 'Runtime file exceeds its byte budget.');
        let handle: FileHandle;
        try {
            handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        }
        catch (error) {
            if (tolerateReplacement && hasCode(error, "ENOENT"))
                return undefined;
            throw error;
        }
        try {
            const opened = await handle.stat();
            checkOwnerAndMode(opened, false);
            if (!identity(before, opened)) {
                if (tolerateReplacement)
                    return undefined;
                throw new StoreError('UNSAFE_PATH', 'Runtime file changed during open.');
            }
            const buffer = Buffer.alloc(maxBytes + 1);
            let length = 0;
            while (length < buffer.length) {
                const chunk = await handle.read(buffer, length, buffer.length - length, length);
                if (!chunk.bytesRead)
                    break;
                length += chunk.bytesRead;
            }
            if (length > maxBytes)
                throw new StoreError('STATE_TOO_LARGE', 'Runtime file exceeds its byte budget.');
            const after = await this.check(target, tolerateReplacement);
            if (!after || !identity(opened, after) || opened.size !== after.size) {
                if (tolerateReplacement)
                    return undefined;
                throw new StoreError('UNSAFE_PATH', 'Runtime file changed during read.');
            }
            return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)), stat: after };
        }
        finally {
            await handle.close();
        }
    }
    async removeOwned(target: string, expected: Stats): Promise<boolean> {
        const current = await this.check(target, true);
        if (!current)
            return false;
        if (!identity(current, expected))
            throw new StoreError('LOCK_LOST', 'Runtime file ownership changed; refusing to unlink.');
        await unlink(target);
        return true;
    }
}
export async function fsyncDirectory(directory: string): Promise<void> {
    // Node/Win32 cannot open directory handles for fsync. File fsync + atomic rename
    // is the Windows demo guarantee, not a claim of power-loss durable directory metadata.
    if (process.platform === 'win32')
        return;
    const handle = await open(directory, constants.O_RDONLY);
    try {
        await handle.sync();
    }
    finally {
        await handle.close();
    }
}

