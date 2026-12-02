import type {Actor,DomainRecord,PlatformState,User} from './types.js';
import {PlatformError} from './types.js';
const common=['self:read','self:write','self:profile.write','session:read','session:revoke','stepup:begin','stepup:verify','authenticator:enroll','recovery:request','support:create','support:read','support:write','operation:read','export:read','export:download','approval:request'];
export const rolePermissions:Readonly<Record<string,readonly string[]>>=Object.freeze({
 registered:common,
 consumer:[...common,'consumer:read','key:read','key:create','key:update','key:revoke','key:rotate','key:secret.deliver','usage:read','usage:export','quote:create','quote:accept','payment:create','payment:read','credit:read','refund:create','refund:read','supply:apply','supply:authorization.begin','supply:authorization.complete','supply:authorization.read'],
 supplier:[...common,'consumer:read','key:read','key:create','key:update','key:revoke','key:rotate','key:secret.deliver','usage:read','usage:export','quote:create','quote:accept','payment:create','payment:read','credit:read','refund:create','refund:read','supply:apply','supply:authorization.begin','supply:authorization.complete','supply:authorization.read','supply:read','supply:usage.read','supply:policy.write','supply:pause','supply:resume','supply:revoke','earnings:read','settlement:read','settlement:export','payout-account:read','payout-account:write','payout:read','payout:create','payout:cancel'],
 operator:[...common,'supply:review','operation:review','support:escalate','support:assign','support:reply','support:resolve','risk:read','approval:read','evidence:read'],
 support_agent:[...common,'support:assign','support:reply','support:resolve','support:escalate'],
 supply_reviewer:[...common,'supply:review','operation:review','risk:read'],
 finance_preparer:[...common,'payment:read','refund:read','payout:read','settlement:review','settlement:prepare','reconciliation:read','adjustment:prepare'],
 finance_reviewer:[...common,'refund:review','payout:review','settlement:review','settlement:publish','reserve:release','reconciliation:read','reconciliation:resolve','adjustment:approve','adjustment:post'],
 risk_reviewer:[...common,'risk:read','risk:create','risk:decide','incident:control','approval:read','approval:decide'],
 config_preparer:[...common,'config:read','config:prepare'],
 config_reviewer:[...common,'config:read','config:approve','config:activate'],
 auditor:[...common,'audit:read','audit:export','reconciliation:read','settlement:review'],
 security_admin:[...common,'staff:manage','approval:read','approval:decide','evidence:read','evidence:verify','incident:control','recovery:review','recovery:execute','authenticator:bootstrap'],
 admin:[...common,'staff:manage','approval:read','evidence:read']
});
const restricted=new Set(['getMe','getProvisioning','listSessions','revokeSessions','logout','listAgreements','getPreferences','getBalance','listKeys','getKey','listUsage','getUsageSummary','getPaymentOrder','listPaymentOrders','getRefund','getCreditOperation','listSupplyAccounts','getSupplyStatus','listSupplyUsage','getEarnings','listSettlements','getSettlement','listSettlementLines','listPayoutAccounts','listPayouts','getPayout','getOperation','listSupportTickets','getSupportTicket','createSupportTicket','appendSupportMessage','requestRecovery','getExport','listAuthenticators','listAuthenticatorBootstrapRequests','listRecoveryCases','listContactChannels','listSupportMessages']);
export function restrictedOperationAllowed(operationId:string):boolean{return restricted.has(operationId);}
export function isStaffUser(user:User):boolean{return user.roles.some(r=>['operator','admin','support_agent','supply_reviewer','finance_preparer','finance_reviewer','risk_reviewer','config_preparer','config_reviewer','auditor','security_admin'].includes(r)||r.startsWith('staff:'));}
export function effectivePermissions(state:PlatformState,actor:Actor,now:string,targetId?:string):string[]{
 const user=state.users[actor.userId];if(!user)return [];
 const permitted=new Set<string>();for(const role of user.roles){if(!actor.roles.includes(role))continue;for(const p of rolePermissions[role]??[])permitted.add(p);if(/^[a-z][a-z-]*:[a-z.-]+$/.test(role))permitted.add(role);}
 if(actor.audience==='ops')for(const grant of Object.values(state.roleGrants??{})){if(grant.subject_id!==user.id||grant.status!=='active'||grant.revoked_at||typeof grant.expires_at!=='string'||grant.expires_at<=now||grant.audience!=='ops')continue;if(grant.target_id&&grant.target_id!==targetId)continue;if(Array.isArray(grant.permissions))for(const p of grant.permissions)if(typeof p==='string'&&/^[a-z][a-z-]*:[a-z.-]+$/.test(p))permitted.add(p);}
 if(actor.audience==='app')return [...permitted].filter(p=>common.includes(p)||rolePermissions.consumer!.includes(p)||rolePermissions.supplier!.includes(p)).sort();
 return [...permitted].sort();
}
export function assertPermission(state:PlatformState,actor:Actor,permission:string,now:string,targetId?:string):void{
 const user=state.users[actor.userId];if(!user)throw new PlatformError('UNAUTHENTICATED',401);
 if(!effectivePermissions(state,actor,now,targetId).includes(permission))throw new PlatformError('FORBIDDEN',403);
}
export function assertOperationAccess(state:PlatformState,actor:Actor,operation:{id:string;path:string;permissions:readonly string[];targetId?:string},now:string):void{
 const user=state.users[actor.userId];if(!user)throw new PlatformError('UNAUTHENTICATED',401);
 if(user.status!=='active'&&!restrictedOperationAllowed(operation.id))throw new PlatformError('ACCOUNT_RESTRICTED',403);
 if(operation.path.startsWith('/ops/')){if(actor.audience!=='ops')throw new PlatformError('AUDIENCE_MISMATCH',403);if(!isStaffUser(user))throw new PlatformError('FORBIDDEN',403);for(const p of operation.permissions)assertPermission(state,actor,p,now,operation.id==='acknowledgeIncident'?operation.targetId:undefined);}
 else if(!operation.path.startsWith('/internal/')){if(actor.audience!=='app'&&!operation.path.startsWith('/me')&&!operation.path.startsWith('/auth/')&&!operation.path.startsWith('/exports/'))throw new PlatformError('AUDIENCE_MISMATCH',403);for(const p of operation.permissions)assertPermission(state,actor,p,now,operation.id==='acknowledgeIncident'?operation.targetId:undefined);}
}
/** Only the synthetic local persona receives this explicit test permission list. */
export const demoStaffPermissions=Object.freeze([...new Set(Object.values(rolePermissions).flat())]);
