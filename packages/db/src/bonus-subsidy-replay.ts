import {BONUS_SUBSIDY_COLLECTIONS,executeBonusSubsidyCommand,digest,object,str,type BonusSubsidyCommand,type DomainRecord,type EngineDependencies,type PlatformState} from '@anygrok/domain';
import {StoreError} from './errors.js';
import {canonicalJson} from './json.js';

/** Replays explicit, immutable commands FROM before. Proposed result rows are never input. */
export function replayBonusSubsidyEvents(before:PlatformState,events:readonly DomainRecord[],environment:string):PlatformState {
 const draft=structuredClone(before);let sequence=BigInt(Object.keys(draft.bonusSubsidyEvents).length);
 for(const event of events){
  if(event.sequence!==(++sequence).toString()||draft.bonusSubsidyEvents[String(event.event_id)]||event.command_digest!==digest(event.command))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_EVENT_ORDER_OR_DIGEST_INVALID');
  const command=object(event.command) as unknown as BonusSubsidyCommand;
  if(command.eventId!==event.event_id)throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_EVENT_ID_MISMATCH');
  const at=String(event.occurred_at);if(!Number.isFinite(Date.parse(at))||new Date(at).toISOString()!==at)throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_EVENT_CLOCK_INVALID');const deps:EngineDependencies={environment,demo:draft.demo,now:()=>at,id:()=>{throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_REPLAY_UNDECLARED_ID');}};
  executeBonusSubsidyCommand(draft,deps,structuredClone(command));
  if(canonicalJson(draft.bonusSubsidyEvents[command.eventId])!==canonicalJson(event))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_EVENT_RESULT_MISMATCH');
 }
 return draft;
}
export function newBonusSubsidyEvents(before:PlatformState,after:PlatformState):DomainRecord[] {
 for(const [id,event]of Object.entries(before.bonusSubsidyEvents))if(!after.bonusSubsidyEvents[id]||canonicalJson(after.bonusSubsidyEvents[id])!==canonicalJson(event))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_EVENT_HISTORY_IMMUTABLE');
 return Object.entries(after.bonusSubsidyEvents).filter(([id])=>!before.bonusSubsidyEvents[id]).map(([,event])=>event).sort((a,b)=>BigInt(str(a,'sequence'))<BigInt(str(b,'sequence'))?-1:1);
}
/** Minimal exact partition comparison; callers separately verify other aggregate command kinds. */
export function assertBonusSubsidyReplay(before:PlatformState,after:PlatformState,replayed:PlatformState):void {
 for(const name of BONUS_SUBSIDY_COLLECTIONS)if(canonicalJson(replayed[name])!==canonicalJson(after[name]))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_REPLAY_PARTITION_MISMATCH:'+name);
 const relatedLots=new Set([...Object.values(before.bonusGrants),...Object.values(after.bonusGrants)].flatMap(g=>typeof g.lot_id==='string'?[g.lot_id]:[]));
 for(const id of relatedLots)if(canonicalJson(replayed.fundingLots[id]??null)!==canonicalJson(after.fundingLots[id]??null))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_REPLAY_LOT_MISMATCH');
 for(const [id,j]of Object.entries(replayed.journals))if(!before.journals[id]&&canonicalJson(j)!==canonicalJson(after.journals[id]))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_REPLAY_JOURNAL_MISMATCH');
 for(const [id,j]of Object.entries(after.journals))if(['bonus_issue','bonus_expiry','platform_subsidy_expense'].includes(String(j.kind))&&!before.journals[id]&&canonicalJson(j)!==canonicalJson(replayed.journals[id]??null))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_UNREPLAYED_JOURNAL');
 for(const [key,a]of Object.entries(replayed.ledgerAccounts))if(canonicalJson(a)!==canonicalJson(before.ledgerAccounts[key]??null)&&canonicalJson(a)!==canonicalJson(after.ledgerAccounts[key]??null))throw new StoreError('INVALID_STATE','BONUS_SUBSIDY_REPLAY_ACCOUNT_MISMATCH');
}
