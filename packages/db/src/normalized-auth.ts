import {createHash} from 'node:crypto';
import type {PlatformState,DomainRecord} from '@anygrok/domain';
import type {RelationalTransaction} from './relational.js';
import {canonicalJson} from './json.js';
import {mappedId,field,nullable} from './normalized-mapper.js';
import {mappingRequired} from './normalized-validation.js';
/** Dedicated identity persistence does not invoke economic prepared units or confer financial permissions. */
export async function syncNormalizedAuth(tx:RelationalTransaction,before:PlatformState|undefined,after:PlatformState):Promise<void>{
 if(after.demo)return;
 for(const [tokenHash,r]of Object.entries(after.sessions)){
  if(!r.sessionId&&!r.session_id)continue; // OAuth/PKCE transaction, not an authenticated session.
  const old=before?.sessions[tokenHash];if(old&&canonicalJson(old)===canonicalJson(r))continue;
  const sessionId=String(r.sessionId??r.session_id),user=String(r.userId??r.user_id),created=String(r.createdAt??r.created_at),expires=String(r.expiresAt??r.expires_at),revoked=r.revokedAt??r.revoked_at??null,strength=String(r.authStrength??r.auth_strength??'');
  if(!/^[a-f0-9]{64}$/.test(tokenHash)||!strength||!after.users[user]||!Number.isFinite(Date.parse(created))||!Number.isFinite(Date.parse(expires)))mappingRequired('sessions/'+sessionId,'token-hash-auth-strength-user-and-dates');
  await tx.$executeRaw`INSERT INTO anygrok_business.auth_sessions(id,user_id,token_hash,audience,auth_strength,expires_at,revoked_at,created_at) VALUES(${mappedId(sessionId)}::uuid,${mappedId(user)}::uuid,${tokenHash}::anygrok_business.digest256,${String(r.audience)},${strength},${expires}::timestamptz,${revoked}::timestamptz,${created}::timestamptz) ON CONFLICT(id) DO UPDATE SET revoked_at=EXCLUDED.revoked_at`;
 }
 for(const [key,r]of Object.entries(after.stepUps)){
  if(r.verified!==true)continue;const old=before?.stepUps[key];if(old&&canonicalJson(old)===canonicalJson(r))continue;
  const scope='stepUps/'+key,ceremony=after.authCeremonies[key];const challenge=typeof r.challenge_hash==='string'?r.challenge_hash:typeof ceremony?.challenge==='string'?createHash('sha256').update(ceremony.challenge).digest('hex'):mappingRequired(scope,'challenge_hash');
  const verified=field(r,'verified_at',scope);
  await tx.$executeRaw`INSERT INTO anygrok_business.step_up_evidence(id,session_id,user_id,purpose,action_digest,challenge_hash,verified_at,expires_at,consumed_at) VALUES(${mappedId(key)}::uuid,${mappedId(field(r,'session_id',scope))}::uuid,${mappedId(field(r,'user_id',scope))}::uuid,${field(r,'action',scope)},${field(r,'intent_digest',scope).replace(/^sha256:/,'')}::anygrok_business.digest256,${challenge.replace(/^sha256:/,'')}::anygrok_business.digest256,${verified}::timestamptz,${field(r,'expires_at',scope)}::timestamptz,${nullable(r,'consumed_at')}::timestamptz) ON CONFLICT(id) DO UPDATE SET consumed_at=EXCLUDED.consumed_at`;
 }
}
