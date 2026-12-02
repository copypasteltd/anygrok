import { object, text, type JsonRecord } from './api';
export const artifactFields:Readonly<Record<string,readonly string[]>>={
 query_policy:['timezone','default_window_ms','max_window_ms','snapshot_ttl_ms','max_export_rows','max_export_bytes'],
 model_catalog:['catalog_version_id','items','api_routes','options','evidence_refs','native_namespace','valid_until'],
 integration_policy:['native_namespace','groups','access_profiles','evidence_refs','manifest_ref','contract_digest'],
 financial_policy:['currency_config_id','monetary_scale_version_id','currency_label','native_unit','native_to_money','ledger_scale','native_scale','channel_scale','calculation_scale','rounding_mode','fee_fraction','tax_fraction','sharing_fraction','reserve_fraction','allocation_order','channel_config_id','merchant_id','legal_terms_version_id','quote_ttl_seconds','weekly_timezone','weekly_wait_seconds','minimum_payout','maximum_payout','native_instance','native_epoch','native_actor_ref','native_contract_digest','mixed_sources_enabled','reserve_hold_seconds','checkout_origins','timezone_config_id','payout_channel_config_id','beneficiary_policy_id','version'],
 supply_policy:['region_config_ids','product_scope_ids','agreement_version_ids','consent_digest','application_period','callback_configs','access_profile_ids','max_concurrency','native_namespace','quarantine_group_id','market_group_id','evidence_refs','sharing_rule_version_id','qualification_mode','expires_at'],
 data_retention:['log_days','audit_days','finance_years','export_ttl_seconds','policy_version'],
 feature_flag:['scope','enabled','evidence_refs','expires_at'],
 currency:['currency','native_unit','native_to_money','ledger_scale','native_scale','channel_scale','calculation_scale','simulation','real_value'],
 risk_policy:['policy_version','rules','reserve_policy_id','allow_self_supply','evidence_refs'],
 pricing:['source_catalog_ref','native_namespace','prices','effective_at','evidence_refs'],
 sharing_rule:['policy_version','scope','sharing_fraction','eligible_evidence_kinds','evidence_refs'],
 payment_channel:['provider','merchant_id','currency_config_ids','region_config_ids','callback_config_id','policy_ref','adapter_id','checkout_origins','evidence_refs'],
 payout_channel:['provider','merchant_id','currency_config_ids','region_config_ids','callback_config_id','policy_ref','adapter_id','beneficiary_policy_id','evidence_refs'],
 identity_policy:['schema_version','version','environment','valid_from','expires_at','session','x','agreement','webauthn','notification']
};
function forbidden(value:unknown, depth=0):boolean {
 if(depth>20) return true; if(!value||typeof value!=='object') return false;
 return Object.entries(value).some(([key,v])=>/^(?:__proto__|constructor|prototype|verified|is_verified|approved_by|verification_method)$/i.test(key)||/secret|password|private.?key|access.?token|refresh.?token|authorization.?code/i.test(key)||forbidden(v,depth+1));
}
export function parseArtifactPayload(kind:string,raw:string):JsonRecord {
 if(raw.length>65536||!artifactFields[kind])throw Error('不支持的类型或工件过大');
 let parsed:unknown;try{parsed=JSON.parse(raw);}catch{throw Error('工件必须是有效JSON对象');}
 if(parsed===null||typeof parsed!=='object'||Array.isArray(parsed)||forbidden(parsed))throw Error('工件不得含秘密、原型字段或客户端verified/approval事实');
 const data=object(parsed); if(!Object.keys(data).length||Object.keys(data).some(key=>!artifactFields[kind]!.includes(key)))throw Error('工件字段不在该类型已冻结schema内');
 if(kind==='query_policy') {const integer=(k:string,min:number,max:number)=>typeof data[k]==='number'&&Number.isSafeInteger(data[k])&&Number(data[k])>=min&&Number(data[k])<=max;if(data.timezone!=='UTC'||!integer('default_window_ms',60000,2678400000)||!integer('max_window_ms',60000,2678400000)||!integer('snapshot_ttl_ms',10000,900000)||Number(data.default_window_ms)>Number(data.max_window_ms))throw Error('查询政策范围/UTC/TTL不符合固定schema');}
 if(kind==='feature_flag'&&(typeof data.scope!=='string'||typeof data.enabled!=='boolean'))throw Error('开关工件需scope及enabled字段，不代表证据已获批准');
 return data;
}
export function evidenceMatches(row:JsonRecord,subject:string,digest:string,now=Date.now()):boolean { return row.subject_id===subject && row.target_digest===digest && row.status==='verified' && !row.revoked_at && typeof row.expires_at==='string' && Number.isFinite(Date.parse(row.expires_at)) && Date.parse(row.expires_at)>now; }
export function canReviewOwn(requester:unknown,userId:string):boolean { return typeof requester==='string'&&requester!==userId; }
/** Checkout is an explicit user navigation only; provider success query is never inspected. */
export function checkoutUrl(order:unknown):string|null { const row=object(order);if(!['created','awaiting_confirmation'].includes(text(row.receipt_status,''))||typeof row.checkout_url!=='string')return null;try{const url=new URL(row.checkout_url);if(url.protocol!=='https:'||url.username||url.password||url.hash)return null;return url.href;}catch{return null;} }
