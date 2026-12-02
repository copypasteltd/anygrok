import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProvenance, loadVerifiedMetadata } from '../../../../scripts/dependency-provenance.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const outputDir = path.join(root, 'docs/remediation/continue-2026-12-03/dependency-remediation/provenance');
const report = await runProvenance(root, { outputDir, concurrency: 6, timeoutMs: 15000, refresh: false, refreshAdvisories: true, onProgress: value => console.error(JSON.stringify(value)) });
const metadata = await loadVerifiedMetadata(root, outputDir);
console.log(JSON.stringify({ report, verifiedMetadata: { status: metadata.status, lockSha256: metadata.lockSha256, count: metadata.metadata.size, missingMetadata: metadata.missingMetadata } }, null, 2));
if (report.registryUnknown.length || report.advisory.failures || metadata.missingMetadata.length) process.exitCode = 2;
