import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { canonicalJson } from './json.js';
import { assertStateTransition } from './invariants.js';
export type BackupDomain='business_database'|'native_database'|'config'|'secrets'|'evidence'|'responsibilities';
export interface BackupArtifact { domain:BackupDomain; artifactId:string; sha256:string; bytes:number; snapshotId:string; lsn:string|null; encryptedKeyRef:string; version:string; faultDomain:string; }
export interface BackupManifest {
    format:'anygrok-backup-manifest';version:1;backupSetId:string;createdAt:string;maintenanceBarrierRef:string;
    mappingVersion:1;binaryDigest:string;configVersion:string;secretVersions:string[];auditAnchor:string|null;
    artifacts:BackupArtifact[];responsibilityDigest:string;retentionPolicyRef:string;backupActorRef:string;restoreActorRef:string;keyCustodianRef:string;digest:string;
}
const HASH=/^sha256:[a-f0-9]{64}$/;
const sha=(value:unknown)=>'sha256:'+createHash('sha256').update(canonicalJson(value)).digest('hex');
function fail(message:string):never{throw new StoreError('INVALID_STATE',message);}
export function createBackupManifest(input:Omit<BackupManifest,'format'|'version'|'mappingVersion'|'digest'>):BackupManifest{
    const manifest={...input,format:'anygrok-backup-manifest' as const,version:1 as const,mappingVersion:1 as const};
    validateManifestFields(manifest);return {...manifest,digest:sha(manifest)};
}
function validateManifestFields(m:Omit<BackupManifest,'digest'>):void{
    if(!m.backupSetId||!m.maintenanceBarrierRef||!m.configVersion||!m.retentionPolicyRef||!m.binaryDigest||!HASH.test(m.binaryDigest)||!HASH.test(m.responsibilityDigest)||m.auditAnchor!==null&&!HASH.test(m.auditAnchor)||!Number.isFinite(Date.parse(m.createdAt)))fail('Backup manifest references are incomplete.');
    if(new Set([m.backupActorRef,m.restoreActorRef,m.keyCustodianRef]).size!==3||!m.backupActorRef||!m.restoreActorRef||!m.keyCustodianRef)fail('Backup, restore and key custody responsibilities must be separate.');
    const domains=new Set<BackupDomain>(),ids=new Set<string>();
    for(const a of m.artifacts){
        if(!HASH.test(a.sha256)||!Number.isSafeInteger(a.bytes)||a.bytes<0||!a.snapshotId||!a.encryptedKeyRef||!a.version||!a.faultDomain||!a.artifactId||ids.has(a.artifactId))fail('Backup artifact identity or encryption metadata is incomplete.');
        if(a.domain==='business_database'&&(!a.lsn||!/^([0-9A-F]+)\/([0-9A-F]+)$/i.test(a.lsn)))fail('Business database snapshot requires its recorded LSN.');
        ids.add(a.artifactId);domains.add(a.domain);
    }
    for(const d of ['business_database','native_database','config','secrets','evidence','responsibilities'] as const)if(!domains.has(d))fail('Backup set is missing a required domain.');
    if(new Set(m.artifacts.map(a=>a.faultDomain)).size<2)fail('Backup artifacts need an independent fault-domain copy.');
    if(!m.secretVersions.length||m.secretVersions.some(v=>!v))fail('Secret versions must be explicitly indexed, never replaced by new credentials.');
}
export function verifyBackupManifest(manifest:BackupManifest):void{
    if(manifest.format!=='anygrok-backup-manifest'||manifest.version!==1||manifest.mappingVersion!==1)fail('Unsupported backup manifest version.');
    const {digest,...payload}=manifest;validateManifestFields(payload);
    if(!HASH.test(digest)||!timingSafeEqual(Buffer.from(digest),Buffer.from(sha(payload))))fail('Backup manifest digest mismatch.');
}
/** Encrypt bytes locally. Caller resolves keyRef using separately authorized custody, never embed keys in the manifest. */
export function encryptBackupArtifact(plaintext:Uint8Array,key:Uint8Array,keyRef:string,aad:string):Buffer{
    if(key.byteLength!==32||!keyRef||!aad||plaintext.byteLength>64*1024*1024)fail('Backup encryption parameters invalid.');
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(aad));
    const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
    return Buffer.from(canonicalJson({format:'anygrok-encrypted-artifact',version:1,algorithm:'AES-256-GCM',keyRef,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')}));
}
export function decryptBackupArtifact(encrypted:Uint8Array,key:Uint8Array,keyRef:string,aad:string):Buffer{
    if(key.byteLength!==32||encrypted.byteLength>96*1024*1024)fail('Backup decryption parameters invalid.');
    try{const e=JSON.parse(Buffer.from(encrypted).toString('utf8')) as Record<string,unknown>;
        if(e.format!=='anygrok-encrypted-artifact'||e.version!==1||e.algorithm!=='AES-256-GCM'||e.keyRef!==keyRef||Object.keys(e).sort().join(',')!=='algorithm,ciphertext,format,iv,keyRef,tag,version')throw Error();
        const iv=Buffer.from(String(e.iv),'base64'),tag=Buffer.from(String(e.tag),'base64');if(iv.length!==12||tag.length!==16)throw Error();
        const cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(aad));cipher.setAuthTag(tag);
        return Buffer.concat([cipher.update(Buffer.from(String(e.ciphertext),'base64')),cipher.final()]);
    }catch{throw new StoreError('STATE_CORRUPT','Encrypted backup authentication failed; no restoration was attempted.');}
}
export interface RestoreObservation { artifactId:string;sha256:string;snapshotId:string;lsn:string|null;version:string; }
/** Read-only verification. Never opens a database, runs a restore command, sends money or clears unknown work. */
export function verifyRestorePlan(manifest:BackupManifest,observed:RestoreObservation[],state:PlatformState):{status:'ready_for_authorized_drill'|'held';issues:string[];externalChecksPending:string[]}{
    verifyBackupManifest(manifest);const issues:string[]=[];
    const seen=new Set<string>();for(const o of observed){if(seen.has(o.artifactId))issues.push('DUPLICATE_OBSERVED_ARTIFACT');seen.add(o.artifactId);}
    for(const expected of manifest.artifacts){const actual=observed.find(o=>o.artifactId===expected.artifactId);if(!actual||actual.sha256!==expected.sha256||actual.snapshotId!==expected.snapshotId||actual.lsn!==expected.lsn||actual.version!==expected.version)issues.push('ARTIFACT_IDENTITY_MISMATCH:'+expected.artifactId);}
    try{assertStateTransition(state,state);}catch{issues.push('RESTORED_BUSINESS_INVARIANTS_FAILED');}
    if(sha(responsibilitySnapshot(state))!==manifest.responsibilityDigest)issues.push('FINANCIAL_RESPONSIBILITY_MISMATCH');
    const anchor=auditArchiveAnchor(state);if(anchor!==manifest.auditAnchor)issues.push('AUDIT_ANCHOR_MISMATCH');
    return {status:issues.length?'held':'ready_for_authorized_drill',issues,externalChecksPending:['NATIVE_DATABASE_SNAPSHOT_AUTHORITY','PAYMENT_AND_PAYOUT_PROVIDER_RECONCILIATION','NATIVE_STOP_DRAIN_COVERAGE','INDEPENDENT_ARCHIVE_ANCHOR','RESTORE_DRILL_RPO_RTO']};
}
/** Recomputes a local archive chain over EVERY event, not just the last event's claimed hash. */
export function auditArchiveAnchor(state:PlatformState):string|null{
    let anchor:string|null=null;for(const event of state.audit)anchor=sha({previous:anchor,event});return anchor;
}
export interface RestoreArtifactBytes { artifactId:string; bytes:Uint8Array; snapshotId:string;lsn:string|null;version:string; }
/** Compute digests from actual bytes supplied by the authorized archive reader. No trusting checksum booleans. */
export function verifyRestoreArtifacts(manifest:BackupManifest,artifacts:RestoreArtifactBytes[],state:PlatformState):ReturnType<typeof verifyRestorePlan>{
    const observed=artifacts.map(a=>({artifactId:a.artifactId,sha256:'sha256:'+createHash('sha256').update(a.bytes).digest('hex'),snapshotId:a.snapshotId,lsn:a.lsn,version:a.version}));
    const result=verifyRestorePlan(manifest,observed,state);
    for(const expected of manifest.artifacts){const actual=artifacts.find(a=>a.artifactId===expected.artifactId);if(actual&&actual.bytes.byteLength!==expected.bytes)result.issues.push('ARTIFACT_SIZE_MISMATCH:'+expected.artifactId);}
    if(result.issues.length)result.status='held';return result;
}
export function responsibilitySnapshot(state:PlatformState):unknown{
    return {operations:state.operations,creditOperations:state.creditOperations,payouts:state.payouts,refunds:state.refunds,payments:state.payments,outbox:state.outbox,serviceInbox:state.serviceInbox,journals:state.journals,bindingEpochs:state.bindingEpochs};
}
export function responsibilityDigest(state:PlatformState):string{return sha(responsibilitySnapshot(state));}
