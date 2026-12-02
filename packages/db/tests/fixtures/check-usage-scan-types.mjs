import ts from 'typescript';
import path from 'node:path';
const root=process.cwd(),files=['packages/domain/src/usage-scan-transitions.ts','packages/db/src/usage-scan-replay.ts','packages/db/src/usage-scan-mapper.ts','packages/db/src/usage-scan-source.ts','apps/worker/src/usage-scanner.ts','apps/worker/src/usage-scan-source-runtime.ts'];
const paths=Object.fromEntries(['domain','db','contracts','sub2api-adapter','payment-adapters','testkit'].map(name=>['@anygrok/'+name,[path.join(root,'packages',name,'src/index.ts')]]));
const options={target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,lib:['lib.es2023.d.ts','lib.dom.d.ts'],strict:true,noUncheckedIndexedAccess:true,exactOptionalPropertyTypes:true,esModuleInterop:true,skipLibCheck:true,noEmit:true,experimentalDecorators:true,emitDecoratorMetadata:true,baseUrl:root,paths,resolveJsonModule:true};
const program=ts.createProgram(files.map(file=>path.join(root,file)),options),diagnostics=ts.getPreEmitDiagnostics(program),owned=new Set(files.map(file=>path.resolve(root,file).toLowerCase())),local=diagnostics.filter(d=>d.file&&owned.has(path.resolve(d.file.fileName).toLowerCase()));
for(const d of diagnostics){const p=d.file?.getLineAndCharacterOfPosition(d.start??0);console.log((d.file?path.relative(root,d.file.fileName):'global')+':'+(p?p.line+1:0)+':'+(p?p.character+1:0)+' TS'+d.code+' '+ts.flattenDiagnosticMessageText(d.messageText,' '));}
console.log(JSON.stringify({noEmit:true,ownedFiles:files.length,ownedDiagnostics:local.length,otherDiagnostics:diagnostics.length-local.length,otherFiles:[...new Set(diagnostics.filter(d=>!local.includes(d)).map(d=>d.file?path.relative(root,d.file.fileName):'global'))]}));
if(diagnostics.length)process.exitCode=1;
