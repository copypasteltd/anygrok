import {BONUS_SUBSIDY_COLLECTIONS,type DomainRecord,type PlatformState} from '@anygrok/domain';
import {canonicalJson} from './json.js';
import {mappingRequired} from './normalized-validation.js';
import {bonusSubsidyEvidenceClosure} from './bonus-subsidy-source-validation.js';
/** Exact append/update capsules for dedicated source-derived records, consumed by restricted root persistence only. */
export interface BonusSubsidySupplement {table:'bonus_grants'|'bonus_commands'|'subsidy_budgets'|'subsidy_expenses'|'bonus_subsidy_events';row:{id:string;payload:DomainRecord;revision:string;source_evidence_refs:string[]};}
const names={bonusGrants:'bonus_grants',bonusCommands:'bonus_commands',subsidyBudgets:'subsidy_budgets',subsidyExpenses:'subsidy_expenses',bonusSubsidyEvents:'bonus_subsidy_events'} as const;
export function bonusSubsidyMappings(before:PlatformState,after:PlatformState):BonusSubsidySupplement[]{
 const output:BonusSubsidySupplement[]=[],closure=bonusSubsidyEvidenceClosure(after).evidenceIds;
 for(const name of BONUS_SUBSIDY_COLLECTIONS){for(const id of Object.keys(before[name]))if(!after[name][id])mappingRequired(name+'/'+id,'permanent-source-history-cannot-be-deleted');for(const [id,row]of Object.entries(after[name])){const old=before[name][id];if(old&&canonicalJson(old)===canonicalJson(row))continue;if(name==='bonusSubsidyEvents'&&old)mappingRequired(name+'/'+id,'immutable-event');
 const refs=new Set<string>(closure);const scan=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){for(const x of v)scan(x);return;}for(const[k,x]of Object.entries(v)){if((k==='evidence_id'||k.endsWith('_evidence_id'))&&typeof x==='string')refs.add(x);if(k==='evidence_ids'&&Array.isArray(x))for(const e of x)if(typeof e==='string')refs.add(e);scan(x);}};scan(row);output.push({table:names[name],row:{id,payload:structuredClone(row),revision:typeof row.revision==='string'?row.revision:typeof row.sequence==='string'?row.sequence:'1',source_evidence_refs:[...refs].sort()}});
 }}return output.sort((a,b)=>a.table.localeCompare(b.table)||a.row.id.localeCompare(b.row.id));
}
