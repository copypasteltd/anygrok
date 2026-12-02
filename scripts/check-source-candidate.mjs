import path from 'node:path';
import {writeFile} from 'node:fs/promises';
import {selectSource} from './package-source.mjs';
import {scanSecretFiles} from './secret-content-scan.mjs';
const root=process.cwd(),selection=await selectSource(root),report=await scanSecretFiles({root,files:selection.files});
const target=path.join(root,'docs/remediation/continue-2026-12-03/final-secret-scan.json');
await writeFile(target,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:report.ok,filesScanned:report.filesScanned,findings:report.findings,syntheticFindings:report.syntheticFindings.length,nonTextFiles:report.nonTextFiles.length,report:path.relative(root,target)}));
if(!report.ok)process.exitCode=1;
