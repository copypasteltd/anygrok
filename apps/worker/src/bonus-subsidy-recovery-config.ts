import {lstat,readFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {createOriginalReceiptHttpLookup,originalReceiptRecoveryConfigSchema,parseOriginalReceiptRecoveryConfig,type PlatformStore} from '@anygrok/db';
import {runBonusSubsidyOnce} from './bonus-subsidy-runtime.js';

/** Public original-ID routing only: never a claim, policy approval, or native dispatch capability. */
export const bonusSubsidyRecoveryConfigSchema=originalReceiptRecoveryConfigSchema.extend({
 command_evidence_refs:z.record(z.uuid(),z.uuid()).refine(refs=>Object.keys(refs).length>0&&Object.keys(refs).length<=20,'One to twenty exact original command mappings required'),
}).strict();
export function parseBonusSubsidyRecoveryConfig(input:unknown,environment:string){
 const {command_evidence_refs,...source}=bonusSubsidyRecoveryConfigSchema.parse(input);
 const config=parseOriginalReceiptRecoveryConfig(source,environment);
 return Object.freeze({...config,authorities:Object.freeze(config.authorities.map(a=>Object.freeze({...a,allowedKinds:Object.freeze([...a.allowedKinds])}))),command_evidence_refs:Object.freeze({...command_evidence_refs})});
}
export interface BonusSubsidyRecoveryFactoryOptions {readonly now?:()=>string;readonly fetcher?:typeof fetch;}
/** Construction readiness and each exact original lookup execute outside store transactions. */
export async function createBonusSubsidyRecoveryRuntime(store:PlatformStore,env:NodeJS.ProcessEnv,options:BonusSubsidyRecoveryFactoryOptions={}){
 const file=env.BONUS_RECOVERY_CONFIG,token=env.BONUS_RECOVERY_TOKEN;let closed=false;
 if(!file&&!token)return{status:'disabled' as const,async tick(){},close(){closed=true;}};
 if(env.WORKER_SERVICE_PROFILE!=='local')throw new Error('Bonus recovery credentials require local profile');
 if(!file||!token)throw new Error('Bonus recovery config and scoped token required together');
 if(env.RECOVERY_RECEIPT_CONFIG||env.RECOVERY_RECEIPT_TOKEN)throw new Error('Local recovery requires one credential domain');
 if(!path.isAbsolute(file))throw new Error('Absolute approved bonus recovery public artifact required');
 const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1048576)throw new Error('Bonus recovery artifact unsafe');
 const environment=env.ANYGROK_ENVIRONMENT;if(!environment)throw new Error('Bonus recovery environment required');
 const config=parseBonusSubsidyRecoveryConfig(JSON.parse(await readFile(file,'utf8')),environment),now=options.now??(()=>new Date().toISOString());
 const source=createOriginalReceiptHttpLookup({endpoint:config.endpoint,environment,token,authorities:config.authorities.map(a=>({...a,allowedKinds:[...a.allowedKinds]})),now,...(options.fetcher?{fetch:options.fetcher}:{})});
 await source.ready();
 const deps={environment,demo:false,now,id:randomUUID};
 return{status:'configured' as const,async tick(){if(!closed)return runBonusSubsidyOnce(store,deps,{limit:20,lookup:source.lookup,resolveOriginalEffect:async command=>config.command_evidence_refs[String(command.command_id)]});},close(){closed=true;}};
}
