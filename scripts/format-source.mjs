import ts from 'typescript';import{readdir,readFile,writeFile}from'node:fs/promises';import path from'node:path';
const skip=new Set(['node_modules','dist','generated']);const targets=[];
async function walk(dir){for(const x of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,x.name);if(x.isDirectory()&&!skip.has(x.name))await walk(p);else if(x.isFile()&&/\.tsx?$/.test(x.name)&&!x.name.includes('.generated.'))targets.push(p);}}
await walk('apps');await walk('packages');await walk('tests');
let changed=0;const printer=ts.createPrinter({newLine:ts.NewLineKind.LineFeed});
for(const p of targets){const text=await readFile(p,'utf8');const source=ts.createSourceFile(p,text,ts.ScriptTarget.Latest,true,p.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);if(source.parseDiagnostics.length)throw new Error('Parse failure, will not reprint: '+p);const next=printer.printFile(source)+'\n';if(text!==next){await writeFile(p,next);changed++;}}
console.log(JSON.stringify({formatted:changed,files:targets.length,tool:'TypeScript AST printer; comments retained',check:'Run full tests after formatting'}));
