import ts from '../../../node_modules/typescript/lib/typescript.js';
import path from 'node:path';
const root=process.cwd(),file='tests/integration/key-create-delivery.test.ts';
const paths=Object.fromEntries(['domain','db','contracts','sub2api-adapter','payment-adapters','testkit'].map(name=>['@anygrok/'+name,[path.join(root,'packages',name,'src/index.ts')]]));
const program=ts.createProgram([path.join(root,file)],{target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,lib:['lib.es2023.d.ts','lib.dom.d.ts'],strict:true,noUncheckedIndexedAccess:true,exactOptionalPropertyTypes:true,esModuleInterop:true,skipLibCheck:true,noEmit:true,experimentalDecorators:true,emitDecoratorMetadata:true,baseUrl:root,paths,resolveJsonModule:true});
const diagnostics=ts.getPreEmitDiagnostics(program);for(const d of diagnostics){const p=d.file?.getLineAndCharacterOfPosition(d.start??0);console.log((d.file?path.relative(root,d.file.fileName):'global')+':'+(p?p.line+1:0)+':'+(p?p.character+1:0)+' TS'+d.code+' '+ts.flattenDiagnosticMessageText(d.messageText,' '));}
console.log(JSON.stringify({noEmit:true,roots:1,sourceFiles:program.getSourceFiles().length,diagnostics:diagnostics.length}));if(diagnostics.length)process.exitCode=1;
