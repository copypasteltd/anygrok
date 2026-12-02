from pathlib import Path, PurePosixPath
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import uuid
import zipfile

REQUIRED_TESTS = ('tests/integration/api.test.ts', 'tests/integration/webauthn.test.ts', 'tests/e2e/console.spec.ts')
STAMP = (2026, 12, 1, 0, 0, 0)

def safe_path(value):
    if not isinstance(value, str) or not value or '\\' in value or ':' in value or '\0' in value:
        raise ValueError('Unsafe archive path')
    p = PurePosixPath(value)
    if p.is_absolute() or any(part in ('', '.', '..') or part.endswith(('.', ' ')) or re.match(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)', part, re.I) for part in value.split('/')) or str(p) != value:
        raise ValueError('Unsafe archive path')
    return p

def regular_bytes(root, name):
    original = root / safe_path(name)
    cursor = original
    while cursor != root:
        if cursor.is_symlink() or (hasattr(cursor, 'is_junction') and cursor.is_junction()):
            raise ValueError('Symlink source refused')
        cursor = cursor.parent
    resolved = original.resolve()
    if not resolved.is_relative_to(root) or not resolved.is_file():
        raise ValueError('Invalid source')
    return resolved.read_bytes()

def validate_manifest(manifest):
    version = manifest.get('version', '')
    if not re.fullmatch(r'\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?', version):
        raise ValueError('Invalid version')
    seen = set()
    folded = set()
    for item in manifest['files']:
        safe_path(item['path'])
        if item['path'] in seen or item['path'].casefold() in folded:
            raise ValueError('Duplicate/case-colliding manifest path')
        seen.add(item['path'])
        folded.add(item['path'].casefold())
        if not isinstance(item['bytes'], int) or item['bytes'] < 0 or not re.fullmatch('[a-f0-9]{64}', item['sha256']):
            raise ValueError('Invalid manifest digest/size')
    if not set(REQUIRED_TESTS).issubset(seen):
        raise ValueError('Required test source missing')
    inventory = manifest['testInventory']
    if inventory['requiredTests'] != list(REQUIRED_TESTS) or len(inventory['suites']) != inventory['fileCount'] or sum(suite['declaredCases'] for suite in inventory['suites']) != inventory['declaredCases']:
        raise ValueError('Test inventory totals mismatch')
    by_path = {item['path']: item for item in manifest['files']}
    suite_paths = [suite['path'] for suite in inventory['suites']]
    if len(suite_paths) != len(set(suite_paths)) or not set(REQUIRED_TESTS).issubset(suite_paths):
        raise ValueError('Required or unique test suite inventory missing')
    for suite in inventory['suites']:
        if suite['path'] not in by_path or suite['sha256'] != by_path[suite['path']]['sha256'] or not isinstance(suite['declaredCases'], int) or suite['declaredCases'] < 0:
            raise ValueError('Test suite/hash mismatch')
    return seen

def entry(name, data, output):
    info = zipfile.ZipInfo(name, STAMP)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    output.writestr(info, data)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('manifest')
    parser.add_argument('--node', required=True)
    args = parser.parse_args()
    root = Path.cwd().resolve()
    out = root / 'releases'
    out.mkdir(exist_ok=True)
    validation = out / 'package-validation.json'
    validation.unlink(missing_ok=True)
    manifest_bytes = Path(args.manifest).resolve().read_bytes()
    manifest = json.loads(manifest_bytes)
    seen = validate_manifest(manifest)
    package = json.loads(regular_bytes(root, 'package.json'))
    if package['version'] != manifest['version']:
        raise ValueError('Package/manifest version mismatch')
    archive = out / ('AnyGrok-source-v' + manifest['version'] + '.zip')
    temporary = archive.with_name(archive.name + '.' + str(uuid.uuid4()) + '.partial')
    manifest_member = 'anygrok/releases/source-manifest.json'
    expected = {'anygrok/' + name for name in seen} | {manifest_member}
    temp_report = validation.with_name(validation.name + '.' + str(uuid.uuid4()) + '.partial')
    try:
        with zipfile.ZipFile(temporary, 'x', zipfile.ZIP_DEFLATED, compresslevel=6) as output:
            for item in manifest['files']:
                data = regular_bytes(root, item['path'])
                if len(data) != item['bytes'] or hashlib.sha256(data).hexdigest() != item['sha256']:
                    raise ValueError('Source changed during packaging: ' + item['path'])
                entry('anygrok/' + item['path'], data, output)
            entry(manifest_member, manifest_bytes, output)
        with tempfile.TemporaryDirectory(prefix='clean-source-', dir=out) as sandbox:
            destination = Path(sandbox)
            with zipfile.ZipFile(temporary) as source:
                names = source.namelist()
                if len(names) != len(set(names)) or set(names) != expected:
                    raise ValueError('ZIP member set mismatch')
                if source.testzip():
                    raise ValueError('ZIP CRC mismatch')
                for info in source.infolist():
                    safe_path(info.filename)
                    if info.is_dir() or (info.external_attr >> 16) & 0o170000 != 0o100000:
                        raise ValueError('Nonregular archive member')
                    target = destination / info.filename
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(source.read(info))
            extracted = destination / 'anygrok'
            actual = {str(p.relative_to(destination)).replace(os.sep, '/') for p in destination.rglob('*') if p.is_file()}
            if actual != expected:
                raise ValueError('Extracted member set mismatch')
            if (destination / manifest_member).read_bytes() != manifest_bytes:
                raise ValueError('Embedded manifest mismatch')
            for item in manifest['files']:
                data = regular_bytes(extracted, item['path'])
                if len(data) != item['bytes'] or hashlib.sha256(data).hexdigest() != item['sha256']:
                    raise ValueError('Extracted hash/size mismatch')
            checked = subprocess.run([args.node, str(root / 'scripts/package-source.mjs'), '--verify-extracted', str(extracted)], cwd=extracted, text=True, encoding='utf-8', capture_output=True, timeout=120, check=False)
            if checked.returncode != 0:
                raise ValueError('Clean extracted AST/source validation failed: ' + checked.stderr)
            sandbox_result = json.loads(checked.stdout)
        # Publication is last: no failed candidate replaces an earlier archive or leaves a stale PASS.
        os.replace(temporary, archive)
        manifest_output = out / 'source-manifest.json'
        manifest_temp = manifest_output.with_name(manifest_output.name + '.' + str(uuid.uuid4()) + '.partial')
        try:
            manifest_temp.write_bytes(manifest_bytes)
            os.replace(manifest_temp, manifest_output)
        finally:
            manifest_temp.unlink(missing_ok=True)
        report = {'schemaVersion': 'anygrok.source-validation.v2', 'version': manifest['version'], 'archive': archive.name, 'files': len(seen), 'archiveEntries': len(expected), 'bytes': archive.stat().st_size, 'sha256': hashlib.sha256(archive.read_bytes()).hexdigest(), 'crc': 'PASS', 'memberSet': 'exact_unique_safe', 'entryHashes': 'all_match', 'entryBytes': 'all_match', 'embeddedManifest': 'exact_match', 'cleanExtraction': sandbox_result, 'testInventory': manifest['testInventory'], 'sourceSelectionPolicy': manifest['validation'], 'limitations': ['Static AST declaration counts are not executed test results.', 'Verifier uses the host-installed TypeScript parser; sandbox contains source only and no dependencies.', 'Pattern scan is not a complete secret audit.', 'External production integrations were not tested.']}
        temp_report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        os.replace(temp_report, validation)
        print(json.dumps(report, ensure_ascii=False))
    finally:
        temporary.unlink(missing_ok=True)
        temp_report.unlink(missing_ok=True)

if __name__ == '__main__':
    main()
