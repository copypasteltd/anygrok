// Read-only syntax preflight while the workspace installer owns dependency linking.
import ts from 'typescript';
import {readFile} from 'node:fs/promises';
const files=['apps/site/src/main.tsx','apps/site/vite.config.ts','apps/console/src/main.tsx','apps/console/src/App.tsx','apps/console/src/api.ts','apps/console/src/access.ts','apps/console/src/session.tsx','apps/console/src/shared.tsx','apps/console/src/consumer.tsx','apps/console/src/finance.tsx','apps/console/src/supply.tsx','apps/console/src/settings.tsx','apps/console/src/ops.tsx','apps/console/src/frontend.test.ts','apps/console/vite.config.ts','packages/ui/src/components.tsx','packages/ui/src/index.ts','packages/ui/src/format.ts'];
let failures=0;
for(const file of files){const source=ts.createSourceFile(file,await readFile(file,'utf8'),ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);for(const d of source.parseDiagnostics){failures++;const point=source.getLineAndCharacterOfPosition(d.start??0);console.log(file+':'+(point.line+1)+':'+(point.character+1)+' '+ts.flattenDiagnosticMessageText(d.messageText,' '));}}
console.log(JSON.stringify({files:files.length,parseErrors:failures}));if(failures)process.exitCode=1;
