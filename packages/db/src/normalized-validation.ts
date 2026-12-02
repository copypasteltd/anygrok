import {createHash} from 'node:crypto';
import {StoreError} from './errors.js';
import {canonicalJson} from './json.js';
import {normalizedColumns,type NormalizedChange,type NormalizedRows,type NormalizedTable} from './normalized-schema.js';
export function mappingRequired(scope:string,field:string):never{throw new StoreError('INVALID_STATE','NORMALIZED_MAPPING_REQUIRED:'+scope+'.'+field);}
export function normalizedDigest(value:unknown):string{return 'sha256:'+createHash('sha256').update(canonicalJson(value)).digest('hex');}
export function validateNormalizedChange(change:NormalizedChange):void{
 const schema=normalizedColumns[change.table];if(!schema)mappingRequired('table',String(change.table));
 const value=change.row as unknown as Record<string,unknown>;
 if(Object.keys(value).some(key=>!(schema.cols as readonly {name:string}[]).some(c=>c.name===key)))mappingRequired(change.table,'unexpected-column');
 for(const c of schema.cols){const v=value[c.name];if(v===undefined||v===null&&c.required)mappingRequired(change.table,c.name);if(v===null)continue;
  const type:string=c.type;
  if(type==='boolean'){if(typeof v!=='boolean')mappingRequired(change.table,c.name);}
  else if(['smallint','integer'].includes(type)){if(!Number.isSafeInteger(v))mappingRequired(change.table,c.name);}
  else if(type==='jsonb'){canonicalJson(v);}
  else {if(typeof v!=='string')mappingRequired(change.table,c.name);
   if(type==='uuid'&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v as string))mappingRequired(change.table,c.name);
   if(type==='digest256'&&!/^[a-f0-9]{64}$/.test(v as string))mappingRequired(change.table,c.name);
   if(type==='bigint'&&!/^-?(0|[1-9][0-9]*)$/.test(v as string))mappingRequired(change.table,c.name);
   if(type==='timestamptz'&&!Number.isFinite(Date.parse(v as string)))mappingRequired(change.table,c.name);
   if(['amount','nonnegative_amount','unit_rate','fraction','numeric'].includes(type)){
    const scale=['unit_rate','fraction'].includes(type)?18:type==='numeric'?36:12;
    if(!new RegExp('^-?(0|[1-9][0-9]*)([.][0-9]{1,'+scale+'})?$').test(v as string)||['nonnegative_amount','unit_rate','fraction'].includes(type)&&(v as string).startsWith('-'))mappingRequired(change.table,c.name);
   }
  }
 }
}
export function makeNormalizedChange<T extends NormalizedTable>(table:T,row:NormalizedRows[T],sourceEvidenceIds:string[]):NormalizedChange{
 const change={table,row,sourceEvidenceIds} as NormalizedChange;validateNormalizedChange(change);return change;
}
export function normalizedKey(change:NormalizedChange):string{return canonicalJson(normalizedColumns[change.table].keys.map(k=>(change.row as unknown as Record<string,unknown>)[k]));}
