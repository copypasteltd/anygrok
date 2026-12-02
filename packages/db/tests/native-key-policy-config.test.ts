import {test, expect} from 'vitest';
import fc from 'fast-check';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {claimNativeKeyOperation, type DomainRecord, type NativeKeyPolicy} from '@anygrok/domain';
import {parseNativeKeyVerifierPolicy, requireNativeKeyVerifierPolicyBootstrap} from '../src/native-key-policy-config.js';
import {requireNativeKeyPolicy} from '../src/native-key-replay.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {buildNormalizedUnit} from '../src/normalized-unit.js';
import {admitSessionProposal} from '../src/normalized-session-admission.js';
import {replayAuthoritativeProposal, type VerifiedCommandProposal, type VerifierServiceOptions} from '../src/normalized-verifier-service.js';
import {nativeKeyFixture} from './fixtures/native-key-fixture.js';
import type {TrustedNormalizedEvidence} from '../src/normalized-source-validation.js';

const environment = 'synthetic', now = '2026-12-02T12:00:00.000Z';
function fixture() {
    const f = nativeKeyFixture();
    f.policyProof.rawDigest = normalizedDigest('synthetic-original-signed-policy-bytes');
    return {...f, rows: new Map<string, TrustedNormalizedEvidence>(f.rows)};
}
function mutablePolicy(): Record<string, any> { return structuredClone(fixture().policy); }
function bootstrap(f: ReturnType<typeof fixture>, policy = f.policy) {
    return requireNativeKeyVerifierPolicyBootstrap(f.before, policy, environment, now, async id => f.rows.get(id));
}
function replacePolicy(f: ReturnType<typeof fixture>, policy: NativeKeyPolicy) {
    const payload = {write_identity: policy.writeIdentity, groups: policy.groups, access_profiles: policy.accessProfiles,
        key_fields: [...(policy.keyFields ?? [])]} as unknown as DomainRecord;
    f.policyProof.payload = payload;
    f.policyProof.targetDigest = f.policyProof.payloadDigest = normalizedDigest(payload);
    delete f.before.evidenceRecords[policy.evidenceRef];
    f.register(f.before, f.policyProof, now);
}

test('optional absence remains closed; null/array/empty input are not absence', () => {
    expect(parseNativeKeyVerifierPolicy(undefined, environment)).toBeUndefined();
    for (const value of [null, [], {}, '', false, 0]) expect(() => parseNativeKeyVerifierPolicy(value, environment)).toThrow('NATIVE_KEY_VERIFIER_POLICY_CONFIG_INVALID');
});

test('parsing preserves the Round 1 policy fingerprint and artifact contract reference, with independent immutable clones', () => {
    const f = fixture(), input = structuredClone(f.policy), parsed = parseNativeKeyVerifierPolicy(input, environment)!;
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
    expect(parsed.writeIdentity.contractDigest).toBe(f.policy.writeIdentity.contractDigest);
    const snapshot = {write_identity: parsed.writeIdentity, groups: parsed.groups, access_profiles: parsed.accessProfiles, key_fields: [...(parsed.keyFields ?? [])]};
    expect(normalizedDigest(snapshot)).toBe(f.policyProof.targetDigest);
    expect(parseNativeKeyVerifierPolicy(parsed, environment)).toEqual(parsed);
    for (const value of [parsed, parsed.writeIdentity, parsed.groups, parsed.accessProfiles, ...Object.values(parsed.accessProfiles), parsed.keyFields]) expect(Object.isFrozen(value)).toBe(true);
    expect(() => { (parsed.groups as {official: string}).official = '999'; }).toThrow();
    (input as {groups: {official: string; market: string}}).groups = {official: '999', market: '1000'};
    expect(parsed.groups).toEqual(f.policy.groups);
});

test('absent or empty optional keyFields preserve bytes and do not enable features', () => {
    const policy = mutablePolicy(); delete policy.keyFields;
    const parsed = parseNativeKeyVerifierPolicy(policy, environment)!;
    expect(Object.hasOwn(parsed, 'keyFields')).toBe(false);
    policy.keyFields = [];
    expect(parseNativeKeyVerifierPolicy(policy, environment)?.keyFields).toEqual([]);
    policy.keyFields = undefined;
    expect(() => parseNativeKeyVerifierPolicy(policy, environment)).toThrow();
});

const invalidPolicies: [string, (p: Record<string, any>) => void][] = [
    ['root verified flag', p => { p.api_verified = true; }],
    ['missing writeIdentity', p => { delete p.writeIdentity; }],
    ['missing evidenceRef', p => { delete p.evidenceRef; }],
    ['missing groups', p => { delete p.groups; }],
    ['missing profiles', p => { delete p.accessProfiles; }],
    ['unknown identity property', p => { p.writeIdentity.nativeToken = 'not-a-credential'; }],
    ['environment substitution', p => { p.writeIdentity.environment = 'other'; }],
    ['empty identity instance', p => { p.writeIdentity.instance = ''; }],
    ['identity whitespace', p => { p.writeIdentity.instance = ' native-a'; }],
    ['long instance', p => { p.writeIdentity.instance = 'a'.repeat(201); }],
    ['non-string epoch', p => { p.writeIdentity.epoch = 1; }],
    ['empty credential version', p => { p.writeIdentity.credentialVersionRef = ''; }],
    ['credential version control', p => { p.writeIdentity.credentialVersionRef = 'version\n'; }],
    ['long credential version', p => { p.writeIdentity.credentialVersionRef = 'v'.repeat(201); }],
    ['non-digest artifact ref', p => { p.writeIdentity.contractDigest = 'verified'; }],
    ['uppercase artifact digest', p => { p.writeIdentity.contractDigest = 'sha256:' + 'A'.repeat(64); }],
    ['wrong digest length', p => { p.writeIdentity.contractDigest = 'sha256:' + 'a'.repeat(63); }],
    ['date without timezone', p => { p.writeIdentity.approvedAt = '2026-12-02T12:00:00'; }],
    ['rolled-over date', p => { p.writeIdentity.approvedAt = '2026-02-30T12:00:00Z'; }],
    ['leap second', p => { p.writeIdentity.approvedAt = '2026-12-02T12:00:60Z'; }],
    ['wrong date offset', p => { p.writeIdentity.approvedAt = '2026-12-02T12:00:00+24:00'; }],
    ['non-UUID evidence', p => { p.evidenceRef = 'policy-verified'; }],
    ['nil evidence UUID', p => { p.evidenceRef = '00000000-0000-0000-0000-000000000000'; }],
    ['uppercase UUID not canonical', p => { p.evidenceRef = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'; }],
    ['unknown group', p => { p.groups.admin = '301'; }],
    ['same official and market', p => { p.groups.market = p.groups.official; }],
    ['numeric group', p => { p.groups.official = 101; }],
    ['zero group', p => { p.groups.official = '0'; }],
    ['leading zero group', p => { p.groups.official = '01'; }],
    ['negative group', p => { p.groups.official = '-1'; }],
    ['overflow group', p => { p.groups.official = '9223372036854775808'; }],
    ['long group', p => { p.groups.official = '1'.repeat(20); }],
    ['no profiles', p => { p.accessProfiles = {}; }],
    ['many profiles', p => { p.accessProfiles = Object.fromEntries(Array.from({length: 257}, () => [randomUUID(), {group: 'official'}])); }],
    ['non-UUID profile', p => { p.accessProfiles = {basic: {group: 'official'}}; }],
    ['unknown profile property', p => { p.accessProfiles[Object.keys(p.accessProfiles)[0]!].verified = true; }],
    ['arbitrary profile group', p => { p.accessProfiles[Object.keys(p.accessProfiles)[0]!].group = 'admin'; }],
    ['profile array', p => { p.accessProfiles = []; }],
    ['budget feature', p => { p.keyFields = ['budget']; }],
    ['unknown IP feature spelling', p => { p.keyFields = ['ip']; }],
    ['repeated feature', p => { p.keyFields = ['expiry', 'expiry']; }],
    ['null features', p => { p.keyFields = null; }],
    ['many features', p => { p.keyFields = ['expiry', 'ip_allowlist', 'expiry']; }],
];
for (const [name, change] of invalidPolicies) test('strict parser rejects ' + name, () => {
    const policy = mutablePolicy(); change(policy);
    expect(() => parseNativeKeyVerifierPolicy(policy, environment)).toThrow('NATIVE_KEY_VERIFIER_POLICY_CONFIG_INVALID');
});

test('parser rejects inherited/getter/symbol inputs without executing accessors', () => {
    const policy = mutablePolicy(); let calls = 0;
    Object.defineProperty(policy, 'writeIdentity', {get() { calls++; throw Error('not run'); }, enumerable: true});
    expect(() => parseNativeKeyVerifierPolicy(policy, environment)).toThrow('NATIVE_KEY_VERIFIER_POLICY_CONFIG_INVALID');
    expect(calls).toBe(0);
    expect(() => parseNativeKeyVerifierPolicy(Object.create(fixture().policy), environment)).toThrow();
    const symbolic = mutablePolicy(); symbolic[Symbol('verified') as any] = true;
    expect(() => parseNativeKeyVerifierPolicy(symbolic, environment)).toThrow();
    const featureGetter = mutablePolicy(); Object.defineProperty(featureGetter.keyFields, '0', {get() { calls++; return 'expiry'; }, enumerable: true});
    expect(() => parseNativeKeyVerifierPolicy(featureGetter, environment)).toThrow();
    expect(calls).toBe(0);
});

test('valid generated group/profile policies preserve their exact JSON digest and detach from caller mutation', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.uuid(), {minLength: 1, maxLength: 12}), fc.bigInt({min: 1n, max: 9223372036854775806n}), (ids, first) => {
        const policy = mutablePolicy();
        policy.groups = {official: String(first), market: String(first + 1n)};
        policy.accessProfiles = Object.fromEntries(ids.map((id, index) => [id, {group: index % 2 ? 'official' : 'market'}]));
        const originalDigest = normalizedDigest(policy), parsed = parseNativeKeyVerifierPolicy(policy, environment)!;
        expect(normalizedDigest(parsed)).toBe(originalDigest);
        policy.accessProfiles[ids[0]!]!.group = 'caller-mutated';
        expect(normalizedDigest(parsed)).toBe(originalDigest);
    }), {numRuns: 80, seed: 23003});
});

test('maximum bounded profiles/native IDs/identity lengths are accepted without coercion', () => {
    const policy = mutablePolicy();
    policy.groups = {official: '9223372036854775806', market: '9223372036854775807'};
    policy.writeIdentity.instance = 'i'.repeat(200); policy.writeIdentity.epoch = 'e'.repeat(200);
    policy.writeIdentity.credentialVersionRef = 'v'.repeat(200);
    policy.accessProfiles = Object.fromEntries(Array.from({length: 256}, () => [randomUUID(), {group: 'official'}]));
    const parsed = parseNativeKeyVerifierPolicy(policy, environment)!;
    expect(parsed.groups).toEqual(policy.groups); expect(Object.keys(parsed.accessProfiles)).toHaveLength(256);
});

test('bootstrap uses independent lookup and the exact authoritative projection without writes or policy renewal', async () => {
    const f = fixture(), before = structuredClone(f.before), calls: string[] = [];
    const parsed = await requireNativeKeyVerifierPolicyBootstrap(f.before, f.policy, environment, now, async id => {calls.push(id); return f.rows.get(id);});
    expect(parsed).toEqual(f.policy); expect(parsed).not.toBe(f.policy); expect(Object.isFrozen(parsed)).toBe(true);
    expect(calls).toEqual([f.policy.evidenceRef]); expect(f.before).toEqual(before);
    await expect(requireNativeKeyVerifierPolicyBootstrap(f.before, f.policy, environment, now, async () => undefined)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_REQUIRED');
});

const invalidProofs: [string, (f: ReturnType<typeof fixture>) => void][] = [
    ['missing raw bytes digest', f => { delete f.policyProof.rawDigest; }],
    ['empty raw digest', f => { f.policyProof.rawDigest = ''; }],
    ['truncated raw digest', f => { f.policyProof.rawDigest = 'sha256:' + 'a'.repeat(63); }],
    ['uppercase raw digest', f => { f.policyProof.rawDigest = 'sha256:' + 'A'.repeat(64); }],
    ['raw digest without prefix', f => { f.policyProof.rawDigest = 'a'.repeat(64); }],
    ['registry kind', f => { f.policyProof.kind = 'native_key_readback'; }],
    ['registry subject', f => { f.policyProof.subjectId = 'native-b'; }],
    ['registry environment', f => { f.policyProof.environment = 'other'; }],
    ['registry instance', f => { f.policyProof.instance = 'native-b'; }],
    ['registry epoch', f => { f.policyProof.epoch = '2'; }],
    ['registry method', f => { f.policyProof.method = 'human_attestation'; }],
    ['registry issuer', f => { f.policyProof.issuer = 'different-source'; }],
    ['blank registry issuer', f => { f.policyProof.issuer = ''; f.before.evidenceRecords[f.policy.evidenceRef]!.issuer_id = ''; }],
    ['registry source reference', f => { f.policyProof.sourceRef = 'substituted-original'; }],
    ['registry revocation', f => { f.policyProof.revokedAt = now; }],
    ['registry revocation must be explicit null', f => { delete (f.policyProof as any).revokedAt; }],
    ['registry expiry', f => { f.policyProof.expiresAt = now; }],
    ['future registry issuance', f => { f.policyProof.issuedAt = '2026-12-02T12:00:01.000Z'; }],
    ['registry target digest', f => { f.policyProof.targetDigest = normalizedDigest('other-policy'); }],
    ['registry payload digest', f => { f.policyProof.payloadDigest = normalizedDigest('other-policy'); }],
    ['missing aggregate projection', f => { delete f.before.evidenceRecords[f.policy.evidenceRef]; }],
    ['aggregate kind', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.kind = 'native_key_readback'; }],
    ['aggregate subject', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.subject_id = 'other'; }],
    ['aggregate environment', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.environment = 'other'; }],
    ['aggregate instance', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.instance = 'native-b'; }],
    ['aggregate epoch', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.epoch = '2'; }],
    ['aggregate method', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.verification_method = 'provider_signature'; }],
    ['aggregate verified-by mismatch', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.verified_by = 'api-self'; }],
    ['aggregate receipt tampering', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.receipt_digest = normalizedDigest('forged'); }],
    ['aggregate raw substitution', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.source_raw_digest = normalizedDigest('other-original'); }],
    ['aggregate revocation', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.revoked_at = now; }],
    ['aggregate simulation', f => { f.before.evidenceRecords[f.policy.evidenceRef]!.simulation = true; }],
    ['aggregate verified flag alone', f => { f.before.evidenceRecords[f.policy.evidenceRef] = {status: 'verified', api_verified: true}; }],
    ['demo snapshot', f => { f.before.demo = true; }],
];
for (const [name, change] of invalidProofs) test('bootstrap fails closed for ' + name, async () => {
    const f = fixture(); change(f); await expect(bootstrap(f)).rejects.toThrow();
});

test('bootstrap rejects future approval even with matching independent and aggregate fingerprints', async () => {
    const f = fixture(), policy = structuredClone(f.policy);
    (policy.writeIdentity as {approvedAt: string}).approvedAt = '2026-12-02T12:00:01.000Z';
    replacePolicy(f, policy);
    await expect(bootstrap(f, policy)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_BOOTSTRAP_REQUIRED');
});

test('bootstrap rejects approval after original issuance, not merely after boot time', async () => {
    const f = fixture(); f.policyProof.issuedAt = '2026-12-02T11:59:59.000Z';
    const row = f.before.evidenceRecords[f.policy.evidenceRef]!; row.issued_at = f.policyProof.issuedAt;
    await expect(bootstrap(f)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_BOOTSTRAP_REQUIRED');
});

test('bootstrap cannot accept altered policy features/profile/identity under the original fingerprint', async () => {
    for (const change of [(p: Record<string, any>) => {p.groups = {official: '201', market: '101'};},
        (p: Record<string, any>) => {p.keyFields = [];}, (p: Record<string, any>) => {p.writeIdentity.credentialVersionRef = 'other-version';}]) {
        const f = fixture(), policy = structuredClone(f.policy); change(policy);
        await expect(bootstrap(f, policy)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_REQUIRED');
    }
});

test('a caller mutation while registry read is pending cannot alter the frozen verified policy', async () => {
    const f = fixture(), caller = structuredClone(f.policy);
    let release!: () => void; const waiting = new Promise<void>(resolve => {release = resolve;});
    const result = requireNativeKeyVerifierPolicyBootstrap(f.before, caller, environment, now, async id => {await waiting; return f.rows.get(id);});
    (caller.groups as {official: string}).official = '999'; release();
    expect((await result).groups.official).toBe(f.policy.groups.official);
});

test('boot-verified immutable policy does not cache registry authority: current replay fails after revocation', async () => {
    const f = fixture(), policy = await bootstrap(f), after = structuredClone(f.before);
    claimNativeKeyOperation(after, f.deps, f.actor, {...f.claim, ...policy});
    const unit = buildNormalizedUnit(f.before, after, [], {environment, expectedRevision: '0', issuedAt: now, expiresAt: '2026-12-02T12:00:30.000Z'});
    let proposal: VerifiedCommandProposal = {id: unit.id, environment, expectedRevision: '0', expectedStateDigest: unit.stateDigest,
        kind: 'native_key_claim', subjectId: f.opid, actorSessionId: f.actor.sessionId!, operationId: 'createKey', input: f.input,
        evidenceId: null, evidenceIds: [], generatedIds: [], nativeKeyMetadata: {keyRefId: f.kid}, occurredAt: now, expiresAt: unit.expiresAt};
    const options: VerifierServiceOptions = {environment, serviceToken: 'synthetic-token', sessionHmacKey: 'synthetic-key-session-key',
        allowedSessionOrigins: {app: 'https://app.example.invalid', ops: 'https://ops.example.invalid'}, nativeKeyPolicy: policy,
        signer: f.signer, trustedSourceIssuers: [], trustedCommandIssuers: [],
        transaction: async () => {throw Error('No real database');}, readSnapshot: async () => ({state: structuredClone(f.before), revision: '0'}),
        lookup: async id => f.rows.get(id), loadProposal: async () => structuredClone(proposal), persistProposal: async () => {throw Error('No real database');}, now: () => now};
    proposal = admitSessionProposal(f.before, proposal, {token: f.token, csrfToken: f.csrf, origin: options.allowedSessionOrigins!.app}, options, now);
    expect((await replayAuthoritativeProposal(options, unit)).after).toEqual(after);
    const absent = {...options}; delete absent.nativeKeyPolicy;
    await expect(replayAuthoritativeProposal(absent, unit)).rejects.toThrow('NATIVE_KEY_CLAIM_SCOPE_REQUIRED');
    const originalExpiry = f.policyProof.expiresAt; f.policyProof.expiresAt = now;
    await expect(replayAuthoritativeProposal(options, unit)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_REQUIRED');
    f.policyProof.expiresAt = originalExpiry; f.policyProof.revokedAt = now;
    await expect(replayAuthoritativeProposal(options, unit)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_REQUIRED');
    f.rows.delete(f.policy.evidenceRef); // Models databaseTrustedEvidenceLookup's revocation exclusion.
    await expect(requireNativeKeyPolicy(f.before, policy, environment, now, options.lookup)).rejects.toThrow('INDEPENDENT_NATIVE_KEY_POLICY_REQUIRED');
    expect(f.before.operations[f.opid]).toBeUndefined();
});

async function withSyntheticConfig(run: (config: Record<string, any>, file: string, publicPath: string) => Promise<void>) {
    const root = await mkdtemp(path.join(tmpdir(), 'anygrok-key-verifier-config-'));
    try {
        const keys = generateKeyPairSync('ed25519'), privatePath = path.join(root, 'synthetic-private.pem'), publicPath = path.join(root, 'synthetic-public.pem'), file = path.join(root, 'synthetic-config.json');
        await writeFile(privatePath, keys.privateKey.export({format: 'pem', type: 'pkcs8'}));
        await writeFile(publicPath, keys.publicKey.export({format: 'pem', type: 'spki'}));
        await run({environment, databaseUrlEnv: 'SYNTHETIC_DB_NOT_SET', serviceTokenEnv: 'SYNTHETIC_TOKEN_NOT_SET', signingKeyPath: privatePath,
            issuer: 'synthetic', keyId: 'v1', host: '127.0.0.1', port: 39871, trustedSources: [], trustedCommands: []}, file, publicPath);
    } finally { await rm(root, {recursive: true, force: true}); }
}
function checkScript(file: string) {
    return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/normalized-verifier.mjs', '--check-config', file], {
        encoding: 'utf8', timeout: 10000, windowsHide: true,
        env: {...process.env, SYNTHETIC_DB_NOT_SET: 'synthetic-do-not-connect', SYNTHETIC_TOKEN_NOT_SET: 'synthetic-do-not-print-token', SYNTHETIC_HMAC: 'synthetic-do-not-print-hmac'},
    });
}

test('actual --check-config accepts legacy absent policy and reports closed without secret/DB access', async () => {
    await withSyntheticConfig(async (config, file) => {
        await writeFile(file, JSON.stringify(config)); const result = checkScript(file);
        expect(result.error).toBeUndefined(); expect(result.status).toBe(0); expect(result.stderr).toBe('');
        expect(JSON.parse(result.stdout)).toMatchObject({status: 'configuration-parsed', nativeKeyPolicy: 'absent-closed', nativeKeyPolicyEvidence: 'not-checked', database: 'not-connected'});
        expect(result.stdout).not.toMatch(/PRIVATE KEY|synthetic-do-not-print|synthetic-do-not-connect/);
    });
});

test('actual --check-config parses policy with all existing optional fields but never claims evidence checked', async () => {
    await withSyntheticConfig(async (config, file, publicPath) => {
        const issuer = {issuer: 'independent-native-source', keyId: 'native-v1', environment, publicKeyPath: publicPath};
        Object.assign(config, {nativeKeyPolicy: fixture().policy, sessionHmacKeyEnv: 'SYNTHETIC_HMAC',
            allowedSessionOrigins: {app: 'https://app.example.invalid', ops: 'https://ops.example.invalid'}, sessionIdleTimeoutMs: 1800000,
            trustedSources: [issuer], trustedCommands: [issuer], rawReceiptAuthorities: [{...issuer, method: 'native_http_verifier', allowedKinds: ['native_key_policy'], validUntil: '2099-01-01T00:00:00.000Z'}]});
        await writeFile(file, JSON.stringify(config)); const result = checkScript(file);
        expect(result.error).toBeUndefined(); expect(result.status).toBe(0); expect(result.stderr).toBe('');
        const parsed = JSON.parse(result.stdout);
        expect(parsed).toMatchObject({status: 'configuration-parsed', nativeKeyPolicy: 'configuration-parsed', nativeKeyPolicyEvidence: 'not-checked', sourceIssuers: 1, commandIssuers: 1, database: 'not-connected'});
        expect(parsed.note).toContain('not checked'); expect(result.stdout).not.toMatch(/PRIVATE KEY|synthetic-do-not-print|synthetic-do-not-connect/);
        // Parse-only mode does not claim a future approved policy is current evidence.
        config.nativeKeyPolicy.writeIdentity.approvedAt = '2099-01-01T00:00:00.000Z';
        await writeFile(file, JSON.stringify(config)); expect(checkScript(file).status).toBe(0);
    });
});

test('actual --check-config rejects additional config/policy/profile properties and invalid binding without echoing values', async () => {
    await withSyntheticConfig(async (config, file) => {
        for (const change of [
            (c: Record<string, any>) => {c.api_verified = 'synthetic-sensitive-marker';},
            (c: Record<string, any>) => {c.nativeKeyPolicy = {...fixture().policy, api_verified: 'synthetic-sensitive-marker'};},
            (c: Record<string, any>) => {c.nativeKeyPolicy = null;},
            (c: Record<string, any>) => {c.nativeKeyPolicy = structuredClone(fixture().policy); c.nativeKeyPolicy.writeIdentity.environment = 'other';},
            (c: Record<string, any>) => {c.host = '0.0.0.0';},
            (c: Record<string, any>) => {c.trustedSources = [{issuer: 'x', keyId: 'x', environment, publicKeyPath: 'unused', api_verified: 'synthetic-sensitive-marker'}];},
        ]) {
            const changed = structuredClone(config); change(changed); await writeFile(file, JSON.stringify(changed)); const result = checkScript(file);
            expect(result.status).not.toBe(0); expect(result.stdout).not.toContain('configuration-parsed');
            expect(result.stdout + result.stderr).not.toContain('synthetic-sensitive-marker');
        }
    });
});

test('actual --check-config bounds config bytes and masks malformed JSON content', async () => {
    await withSyntheticConfig(async (_config, file) => {
        await writeFile(file, '{"synthetic-sensitive-marker": '); let result = checkScript(file);
        expect(result.status).not.toBe(0); expect(result.stderr).toContain('Verifier configuration JSON invalid'); expect(result.stderr).not.toContain('synthetic-sensitive-marker');
        await writeFile(file, ' '.repeat(1048577)); result = checkScript(file);
        expect(result.status).not.toBe(0); expect(result.stderr).toContain('Verifier configuration exceeds byte limit');
    });
});

test('actual serve source awaits snapshot/current-registry bootstrap before service creation and listen; no aggregate fallback', async () => {
    const source = await readFile(new URL('../../../scripts/normalized-verifier.mjs', import.meta.url), 'utf8');
    const parse = source.indexOf('parseNativeKeyVerifierPolicy(config.nativeKeyPolicy,config.environment)'), check = source.indexOf("if(mode==='--check-config')"), generated = source.indexOf('const generated=await import'),
        lookup = source.indexOf('const lookup=databaseTrustedEvidenceLookup(db)'), boot = source.indexOf('await requireNativeKeyVerifierPolicyBootstrap(snapshot.state,nativeKeyPolicy,config.environment,new Date().toISOString(),lookup)'),
        create = source.indexOf('const server=createNormalizedVerifierService('), listen = source.indexOf('server.listen(');
    expect(parse).toBeGreaterThan(0); expect(check).toBeGreaterThan(parse); expect(generated).toBeGreaterThan(check);
    expect(lookup).toBeGreaterThan(generated); expect(boot).toBeGreaterThan(lookup); expect(create).toBeGreaterThan(boot); expect(listen).toBeGreaterThan(create);
    expect(source.slice(lookup, create)).toContain('const snapshot=await readSnapshot()');
    expect(source.slice(lookup, create)).toContain('await db.$disconnect()');
    expect(source.slice(create, listen)).toContain('...(nativeKeyPolicy?{nativeKeyPolicy}:{})');
    expect(source.slice(create, listen)).toContain('transaction,readSnapshot,lookup,loadProposal');
    expect(source).not.toMatch(/lookup.*(?:\?\?|\|\|).*evidenceRecords/);
});
