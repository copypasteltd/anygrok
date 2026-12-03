import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {bonusSubsidyFixture} from '../../../domain/src/fixtures/bonus-subsidy.js';
import {BONUS_ISSUE_DISPATCH_PROTOCOL} from '../../../domain/src/bonus-subsidy.js';
import {digest,str} from '../../../domain/src/utils.js';

/** Test data only. Never grants production authority or performs a native operation. */
export function nativePgBonusFixture(now:string){
 const environment='synthetic-native-pg-bonus-'+randomUUID(),nativeInstance='bonus-pg-'+randomUUID(),nativeEpoch='12';
 const keys=generateKeyPairSync('ed25519'),f=bonusSubsidyFixture({now,environment,nativeInstance,nativeEpoch,nativeUserRef:'12',originalSigner:{keyId:'pg-bonus-original',...keys}});
 // The demo factory creates a demo currency and a supplier's consumer too. Declare
 // complete, production-shaped synthetic prerequisites before normalized seeding.
 for(const [id,row]of Object.entries(f.state.configs))if(row.simulation===true)delete f.state.configs[id];
 for(const row of Object.values(f.state.consumers))row.currency_policy_id=f.policyId;
 for(const row of Object.values(f.state.suppliers)){row.created_at=now;row.status='pending';}
 const bridge={protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,classification:'platform_promotion_only',native_bucket:'shared_execution_balance',affiliate_side_effects:'reviewed',original_ack_scope:'transport_response_only'};
 f.configure({issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_contract_digest:digest(bridge)});
 const config=f.state.configs[f.configId]!;
 config.evidence_id=f.evidence('bonus_subsidy_policy_contract',f.configId,{config_id:f.configId,version:'1',policy_digest:config.payload_digest!,issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_balance_add_contract:bridge},str(config,'payload_digest'),'config-contract-registry','provider_signature',false);
 const integrationId=randomUUID(),integration={environment,instance_id:nativeInstance,instance_epoch:nativeEpoch,contract_digest:digest(bridge),created_at:now};
 f.state.configs[integrationId]={config_id:integrationId,kind:'integration_policy',version:'1',payload:{native_namespace:integration,contract_digest:digest(bridge)},payload_digest:digest({native_namespace:integration,contract_digest:digest(bridge)}),state:'active',effective_at:now,expires_at:new Date(Date.parse(now)+86400000).toISOString(),created_at:now,simulation:false,environment,approval_ids:f.approvals('integration_policy',integrationId,digest({native_namespace:integration,contract_digest:digest(bridge)}))};
 const grantId=randomUUID(),commandId=randomUUID(),revokedGrantId=randomUUID(),revokedCommandId=randomUUID(),writerInstanceId=randomUUID(),admissionId=randomUUID();
 f.request(grantId);f.claim(grantId,commandId);
 const revokedRequest=f.request(revokedGrantId);f.claim(revokedGrantId,revokedCommandId);
 return{...f,environment,nativeInstance,nativeEpoch,bridge,grantId,commandId,revokedGrantId,revokedCommandId,revokedEvidenceId:revokedRequest.sourceEvidenceId,writerInstanceId,admissionId,originals:f.originals!};
}
