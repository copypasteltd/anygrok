import { randomUUID, createHmac, createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createInitialState, createDemoUser, registerEvidence, requestApproval, decideApproval, type Actor, type PlatformState, type DomainRecord } from '@anygrok/domain';
import { loadConfig, identityPolicySchema } from './config.js';
import { identityPolicyDigest } from './auth-lifecycle.js';
export const clock = '2026-12-02T08:00:00.000Z';
export function receipt(state: PlatformState, kind: string, subject: string, target: string, payload: DomainRecord = {}, issuer = 'fixture-issuer') {
    const signatureKey = 'synthetic-test-key-not-credential';
    const input = { kind, subject_id: subject, target_digest: target, payload, environment: 'simulation', issued_at: clock, expires_at: '2027-01-01T00:00:00.000Z', source_ref: 'fixture:' + randomUUID(), simulation: true };
    const canonical = (value: unknown): string => value && typeof value === 'object' ? Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string,unknown>)[k])).join(',') + '}' : JSON.stringify(value);
    const expectedReceipt = { ...input, payload_digest: 'sha256:' + createHash('sha256').update(canonical(payload)).digest('hex'), instance: null, epoch: null };
    const signature = createHmac('sha256', signatureKey).update(canonical(expectedReceipt)).digest('hex');
    return registerEvidence(state, input, { now: () => clock, id: randomUUID }, { authorityId: issuer, method: 'human_attestation', environment: 'simulation', allowedKinds: [kind], verify: row => createHmac('sha256', signatureKey).update(canonical(row)).digest('hex') === signature });
}
export function identityFixtureState() {
    const state = createInitialState({ demo: true });
    const user = createDemoUser(state, { name: 'Local fixture', subject: 'fixture-user' }, clock);
    const reviewer = createDemoUser(state, { name: 'Reviewer', subject: 'fixture-reviewer', role: 'operator' }, clock);
    const approver = createDemoUser(state, { name: 'Approver', subject: 'fixture-approver', role: 'operator' }, clock);
    const actor: Actor = { userId: user.id, roles: user.roles, audience: 'app', sessionId: randomUUID(), consumerId: user.consumerId! };
    const ops: Actor = { userId: reviewer.id, roles: reviewer.roles, audience: 'ops', sessionId: randomUUID() };
    const ops2: Actor = { userId: approver.id, roles: approver.roles, audience: 'ops', sessionId: randomUUID() };
    const policy = identityPolicySchema.parse({ schema_version: 1, version: 'identity-v1', environment: 'simulation', approval_id: randomUUID(), valid_from: '2026-01-01T00:00:00.000Z', expires_at: '2027-01-01T00:00:00.000Z', session: { key_version: 'k1', absolute_ttl_ms: 86400000, idle_ttl_ms: 1800000, activity_interval_ms: 60000, oauth_ttl_ms: 600000, ceremony_ttl_ms: 300000, step_up_ttl_ms: 300000, auth_freshness_ms: 600000, rotate_on_step_up: true }, x: { config_version: 'x-v1', client_id: 'test-client', redirect_uri: 'https://app.anygrok.example/api/v1/auth/x/callback', scopes: ['tweet.read', 'users.read'] }, agreement: { agreement_version_id: randomUUID(), digest: 'sha256:' + createHash('sha256').update('Synthetic local consent text.').digest('hex'), text: 'Synthetic local consent text.', url: '/legal/platform-v1' }, webauthn: { bootstrap_ttl_ms: 3600000, recovery_ttl_ms: 604800000, recovery_cooldown_ms: 0, minimum_recovery_evidence: 2, allowed_step_up_actions: ['createKey', 'revokeAuthenticator', 'executeRecovery', 'reviewAuthenticatorBootstrap', 'reviewRecovery', 'approveRecovery', 'revokeContactChannel'], recovery_evidence_kinds: ['recovery_identity', 'recovery_historical_factor'] } });
    const evidence = receipt(state, 'identity_policy', policy.version, identityPolicyDigest(policy), { policy_version: policy.version });
    const a = requestApproval(state, ops, { action: 'activateIdentityPolicy', subject_id: policy.version, target_digest: identityPolicyDigest(policy), expires_at: policy.expires_at, evidence_refs: [String(evidence.evidence_id)] }, { now: () => clock, id: () => policy.approval_id });
    decideApproval(state, ops2, String(a.approval_id), { decision: 'approve', expected_digest: identityPolicyDigest(policy), reason_code: 'fixture_approval' }, { now: () => clock });
    for (const current of [actor, ops, ops2]) state.sessions['fixture-session:' + current.sessionId] = { sessionId: current.sessionId!, userId: current.userId, audience: current.audience, createdAt: clock, lastSeenAt: clock, authTime: clock, expiresAt: '2026-12-03T08:00:00.000Z', keyVersion: 'k1', policyVersion: policy.version, revokedAt: null };
    const config = loadConfig({ STORE_DRIVER: 'memory', SESSION_HMAC_KEY: 'fixture-session-key-'.repeat(3), APP_ORIGIN: 'https://app.anygrok.example', OPS_ORIGIN: 'https://ops.anygrok.example', IDENTITY_POLICY_JSON: JSON.stringify(policy) });
    return { state, config, policy, user, actor, ops, ops2 };
}

export async function signedStepUp(store:import('@anygrok/db').PlatformStore,config:import('./config.js').RuntimeConfig,actor:Actor,action:string,id:string,body:unknown,now=clock):Promise<string>{
    const {isoCBOR}=await import('@simplewebauthn/server/helpers');const{WebAuthnService}=await import('./webauthn-service.js');const{commandDigest}=await import('@anygrok/domain');const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=keys.publicKey.export({format:'jwk'}),credentialId=Buffer.from('fixture-factor-'+actor.userId).toString('base64url');const cose=isoCBOR.encode(new Map<number,number|Uint8Array>([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x!,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y!,'base64url'))]]));const origin=actor.audience==='ops'?config.opsOrigin:config.appOrigin,rp=new URL(origin).hostname;
    await store.transaction(s=>{s.authenticators[credentialId]={credential_id:credentialId,user_id:actor.userId,audience:actor.audience,status:'active',rp_id:rp,origin,public_key:Buffer.from(cose).toString('base64url'),counter:'0',created_at:now,device_label:'Synthetic signed factor'};});const service=new WebAuthnService(store,config,()=>now);const options=await service.beginStepUp(actor,{action,target_id:id,intent_digest:commandDigest(action,{params:{id},body})});const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:options.challenge,origin}));const count=Buffer.alloc(4);count.writeUInt32BE(1);const authData=Buffer.concat([createHash('sha256').update(rp).digest(),Buffer.from([0x05]),count]);const signature=sign('sha256',Buffer.concat([authData,createHash('sha256').update(client).digest()]),keys.privateKey);const result=await service.verifyStepUp(actor,{ceremony_id:options.ceremony_id,credential_id:credentialId,client_data_json:client.toString('base64url'),authenticator_data:authData.toString('base64url'),signature:signature.toString('base64url'),user_handle:null});return result.step_up_id;
}

