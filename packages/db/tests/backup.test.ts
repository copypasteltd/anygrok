import {test,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {createBackupManifest,verifyBackupManifest,verifyRestorePlan,verifyRestoreArtifacts,auditArchiveAnchor,encryptBackupArtifact,decryptBackupArtifact,responsibilityDigest,type BackupDomain} from '../src/backup.js';
import {seed} from './store-cases.js';
const hash='sha256:'+'a'.repeat(64);
function manifest(){const s=seed();return createBackupManifest({backupSetId:'synthetic-set',createdAt:'2026-12-02T00:00:00.000Z',maintenanceBarrierRef:'synthetic:stopped-drained',binaryDigest:hash,configVersion:'synthetic:v1',secretVersions:['synthetic-key:v1'],auditAnchor:null,artifacts:(['business_database','native_database','config','secrets','evidence','responsibilities'] as BackupDomain[]).map((domain,i)=>({domain,artifactId:domain,sha256:hash,bytes:10,snapshotId:'synthetic:snapshot',lsn:domain==='business_database'?'1/A':null,encryptedKeyRef:'synthetic:key-custody-v1',version:'1',faultDomain:i===0?'zone-a':'zone-b'})),responsibilityDigest:responsibilityDigest(s),retentionPolicyRef:'synthetic:retention',backupActorRef:'synthetic:backup',restoreActorRef:'synthetic:restore',keyCustodianRef:'synthetic:key-custodian'});}
test('manifest lists all required backup domains and rejects no-key/no-independent-copy or combined duties',()=>{
 const m=manifest();expect(()=>verifyBackupManifest(m)).not.toThrow();
 for(const edit of [(n:typeof m)=>{n.artifacts.pop();},(n:typeof m)=>{n.artifacts.forEach(a=>a.faultDomain='same');},(n:typeof m)=>{n.restoreActorRef=n.backupActorRef;},(n:typeof m)=>{n.artifacts[0]!.encryptedKeyRef='';}]){const n=structuredClone(m);edit(n);expect(()=>verifyBackupManifest(n)).toThrow();}
});
test('restore verifies actual bytes and every audit event instead of checksum claims or the last row alone',()=>{
 const s=seed();s.audit=[{audit_id:'one',action:'synthetic.original'},{audit_id:'two',action:'synthetic.last'}];
 const bytes=Buffer.from('synthetic-backup-artifact'),sha256='sha256:'+createHash('sha256').update(bytes).digest('hex');
 const m=manifest();m.auditAnchor=auditArchiveAnchor(s);for(const a of m.artifacts){a.sha256=sha256;a.bytes=bytes.length;}
 const {format,version,mappingVersion,digest,...input}=m;const updated=createBackupManifest(input);
 const artifacts=updated.artifacts.map(a=>({artifactId:a.artifactId,bytes,snapshotId:a.snapshotId,lsn:a.lsn,version:a.version}));
 expect(verifyRestoreArtifacts(updated,artifacts,s).status).toBe('ready_for_authorized_drill');
 const bad=structuredClone(artifacts);bad[0]!.bytes=Buffer.from('tampered');expect(verifyRestoreArtifacts(updated,bad,s).status).toBe('held');
 s.audit[0]!.action='rewritten';expect(verifyRestoreArtifacts(updated,artifacts,s).issues).toContain('AUDIT_ANCHOR_MISMATCH');
});
test('AES-GCM synthetic backup round-trips and authenticates ciphertext, key reference and AAD',()=>{
 const key=Buffer.alloc(32,7),plain=Buffer.from('SYNTHETIC_CANARY_SECRET_NO_REAL_CREDENTIAL');
 const sealed=encryptBackupArtifact(plain,key,'synthetic:key:v1','set/artifact');expect(sealed.toString()).not.toContain(plain.toString());expect(decryptBackupArtifact(sealed,key,'synthetic:key:v1','set/artifact')).toEqual(plain);
 expect(()=>decryptBackupArtifact(sealed,key,'different','set/artifact')).toThrow();expect(()=>decryptBackupArtifact(sealed,key,'synthetic:key:v1','wrong')).toThrow();
 const edited=JSON.parse(sealed.toString());edited.tag=Buffer.alloc(16).toString('base64');expect(()=>decryptBackupArtifact(Buffer.from(JSON.stringify(edited)),key,'synthetic:key:v1','set/artifact')).toThrow();
});
test('restore verifier never claims restoration PASS and holds missing or changed financial responsibility',()=>{
 const m=manifest(),s=seed(),observed=m.artifacts.map(a=>({artifactId:a.artifactId,sha256:a.sha256,snapshotId:a.snapshotId,lsn:a.lsn,version:a.version}));
 const valid=verifyRestorePlan(m,observed,s);expect(valid.status).toBe('ready_for_authorized_drill');expect(valid.externalChecksPending).toContain('PAYMENT_AND_PAYOUT_PROVIDER_RECONCILIATION');
 observed[0]!.snapshotId='other';expect(verifyRestorePlan(m,observed,s).status).toBe('held');
 s.operations.unknown={remote_effect:'may_have_sent',state:'result_unknown'};expect(verifyRestorePlan(m,m.artifacts.map(a=>({...a})),s).issues).toContain('FINANCIAL_RESPONSIBILITY_MISMATCH');
});
