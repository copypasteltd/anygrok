import {test,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyRawEvidenceReceipt,type RawReceiptAuthority} from '../src/normalized-source-port.js';
const now='2026-12-02T00:00:00.000Z';
test('original raw receipt independently verifies exact bytes, authority kind, namespace and target digest',()=>{
 const{privateKey,publicKey}=generateKeyPairSync('ed25519'),a:RawReceiptAuthority={keyId:'synthetic-key',issuer:'synthetic-issuer',environment:'synthetic',publicKey,method:'provider_signature',allowedKinds:['payment_receipt'],validUntil:'2027-01-01T00:00:00.000Z'};
 const receipt={schema_version:'anygrok.evidence-receipt.v1',event_id:'event1',key_id:a.keyId,kind:'payment_receipt',subject_id:'order1',target_digest:'sha256:'+'a'.repeat(64),payload:{amount:'1',conclusion:'received'},environment:'synthetic',instance:'merchant1',epoch:'1',issued_at:now,expires_at:'2026-12-02T00:05:00.000Z',source_ref:'synthetic/original'};
 const raw=Buffer.from(JSON.stringify(receipt,null,2)),signature=sign(null,raw,privateKey).toString('base64url'),one=verifyRawEvidenceReceipt(raw,signature,'synthetic',[a],now),two=verifyRawEvidenceReceipt(raw,signature,'synthetic',[a],now);
 expect(one.id).toBe(two.id);expect(one.targetDigest).toBe(receipt.target_digest);expect(one.rawDigest).toMatch(/^sha256:/);
 for(const args of [[Buffer.from(JSON.stringify(receipt)),signature,'synthetic',[a],now],[raw,signature,'other',[a],now],[raw,signature,'synthetic',[{...a,allowedKinds:['other']}],now],[raw,signature,'synthetic',[a],'2026-12-02T00:10:00.000Z']] as const)expect(()=>verifyRawEvidenceReceipt(...args as unknown as Parameters<typeof verifyRawEvidenceReceipt>)).toThrow();
});
