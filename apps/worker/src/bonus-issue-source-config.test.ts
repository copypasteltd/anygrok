import path from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import type {PlatformState} from '@anygrok/domain';
import type {loadNativeRuntimePolicy} from '@anygrok/sub2api-adapter';
import {bonusIssueSourceConfigSchema, buildBonusIssueSource, parseBonusIssueSourceConfig, runBonusIssueSourceCLI} from './bonus-issue-source-main.js';

const root = path.resolve('private-source-config-test');
const config = () => ({
 schema_version: 'anygrok.bonus-issue-source.v1',
 binding: {environment: 'test', instance: 'native-1', epoch: 'epoch-1', native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1', profile: 'bonus_issue'},
 issuer: 'bonus-original-source', key_id: 'source-key-1', private_key_path: path.join(root, 'signer.pem'),
 host: '127.0.0.1', port: 8449, native_base_url: 'https://native.example.invalid/',
 registry_endpoint: 'https://registry.example.invalid/evidence-receipt', runtime_policy_path: path.join(root, 'policy.json'),
 journal_path: path.join(root, 'original.runtimestate'), actor: 'bonus-writer', contract_digest: 'sha256:' + 'd'.repeat(64),
 credential_version_ref: 'operator-version-1', writer_instance_id: '00000000-0000-4000-8000-000000000001', max_capture_age_ms: 60000,
});

describe('independent read-only BONUS ISSUE source deployment config', () => {
 it('parses all exact fields and only the bounded bonus_issue binding', () => {
  const raw = config(), parsed = parseBonusIssueSourceConfig(raw, {});
  expect(parsed).toEqual(raw); expect(Object.isFrozen(parsed)).toBe(true); expect(Object.isFrozen(parsed.binding)).toBe(true);
  for (const age of [1000, 300000]) expect(parseBonusIssueSourceConfig({...raw, max_capture_age_ms: age}, {}).max_capture_age_ms).toBe(age);
  for (const patch of [{schema_version: 'v2'}, {binding: {...raw.binding, profile: 'credit'}}, {host: '0.0.0.0'}, {port: 1023}, {port: 65536}, {port: 8449.5}, {max_capture_age_ms: 999}, {max_capture_age_ms: 300001}, {writer_instance_id: 'writer'}, {contract_digest: 'd'.repeat(64)}, {actor: ''}, {bonus_key: 'forbidden'}, {private_key: 'forbidden'}]) expect(() => parseBonusIssueSourceConfig({...raw, ...patch}, {})).toThrow();
  expect(bonusIssueSourceConfigSchema.safeParse({...raw, unknown: true}).success).toBe(false);
 });
 it('rejects relative, traversal, reserved, alias, network and non-fixed HTTPS paths', () => {
  const raw = config();
  for (const field of ['private_key_path', 'runtime_policy_path', 'journal_path'] as const) {
   for (const bad of ['relative.runtimestate', path.join(root, 'bad') + path.sep + '..' + path.sep + 'escape.runtimestate', '//server/share/file.runtimestate', path.join(root, 'nul.runtimestate'), path.join(root, 'trailing.'), path.join(root, 'node_modules', 'file.runtimestate'), path.join(root, 'file:stream.runtimestate'), path.join(root, 'bad\0.runtimestate')]) expect(() => parseBonusIssueSourceConfig({...raw, [field]: bad}, {})).toThrow();
  }
  for (const bad of ['http://native.example.invalid/', 'https://user:pass@native.example.invalid/', 'https://native.example.invalid/path', 'https://native.example.invalid/?q=1', 'https://native.example.invalid/#a']) expect(() => parseBonusIssueSourceConfig({...raw, native_base_url: bad}, {})).toThrow();
  for (const bad of ['http://registry.example.invalid/evidence-receipt', 'https://registry.example.invalid/', 'https://registry.example.invalid/evidence-receipt?token=x', 'https://user@registry.example.invalid/evidence-receipt']) expect(() => parseBonusIssueSourceConfig({...raw, registry_endpoint: bad}, {})).toThrow();
  expect(() => parseBonusIssueSourceConfig({...raw, private_key_path: raw.runtime_policy_path}, {})).toThrow();
  expect(() => parseBonusIssueSourceConfig({...raw, journal_path: path.join(root, 'journal.json')}, {})).toThrow();
 });
 it('rejects writer/refund/payment/native read and signing key env names without reading any secret', async () => {
  const raw = config(); let reads = 0;
  const allowed = ['NATIVE_SOURCE_DATABASE_URL', 'NATIVE_DATABASE_URL', 'NATIVE_SOURCE_SERVICE_TOKEN', 'NATIVE_SOURCE_REGISTRY_TOKEN', 'NATIVE_SOURCE_BONUS_JOURNAL_HMAC_KEY', 'NATIVE_SOURCE_BONUS_CAPABILITY_PUBLIC_KEYS'];
  const env: NodeJS.ProcessEnv = {};
  for (const name of allowed) Object.defineProperty(env, name, {enumerable: true, get() {reads++; throw Error('secret value must not be inspected');}});
  expect(parseBonusIssueSourceConfig(raw, env)).toEqual(raw); expect(reads).toBe(0);
  const readJSON = vi.fn(async () => raw), serve = vi.fn(async () => undefined), log = vi.fn();
  await runBonusIssueSourceCLI(['--check-config', path.join(root, 'config.json')], {readJSON, serve, log}, env);
  expect(reads).toBe(0); expect(serve).not.toHaveBeenCalled();
  for (const name of ['BONUS_ISSUE_KEY', 'BONUS_ISSUE_RUNTIME_CONFIG', 'REFUND_CONTROL_KEY', 'PAYMENT_SECRET', 'NATIVE_ADMIN_KEY', 'NATIVE_BILLING_KEY', 'SUB2API_ADMIN_KEY', 'NATIVE_SOURCE_READ_KEY', 'NATIVE_SOURCE_PRIVATE_KEY', 'NATIVE_SOURCE_SIGNING_KEY', 'NATIVE_SOURCE_SECRET_DECRYPTION_KEY']) {
   const poisoned: NodeJS.ProcessEnv = {};
   Object.defineProperty(poisoned, name, {enumerable: true, get() {reads++; throw Error('rejected credential was read');}});
   expect(() => parseBonusIssueSourceConfig(raw, poisoned)).toThrow('CREDENTIAL_DOMAIN_REJECTED');
   const reader = vi.fn(async () => raw);
   await expect(runBonusIssueSourceCLI(['--check-config', path.join(root, 'config.json')], {readJSON: reader, serve, log}, poisoned)).rejects.toThrow('CREDENTIAL_DOMAIN_REJECTED');
   expect(reader).not.toHaveBeenCalled();
  }
  expect(reads).toBe(0);
 });
 it('check-config reports not ready and constructs no service; serve delegates exactly once', async () => {
  const raw = config(), readJSON = vi.fn(async () => raw), serve = vi.fn(async () => undefined), log = vi.fn(), file = path.join(root, 'config.json');
  await runBonusIssueSourceCLI(['--check-config', file], {readJSON, serve, log}, {});
  expect(readJSON).toHaveBeenCalledExactlyOnceWith(file); expect(serve).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({status: 'configuration-parsed', ready: false, database: 'not-connected', native: 'not-contacted', journal: 'not-opened', signing_key: 'not-read', runtime_policy: 'not-loaded'}));
  await runBonusIssueSourceCLI(['--serve', file], {readJSON, serve, log}, {});
  expect(serve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(raw), {}, log);
  for (const args of [[], ['--serve'], ['--bad', file], ['--serve', 'relative.json'], ['--serve', file, 'extra']]) await expect(runBonusIssueSourceCLI(args, {readJSON, serve, log}, {})).rejects.toThrow('Usage:');
  expect(serve).toHaveBeenCalledTimes(1);
 });
 it('reloads current capability on each read and rejects revocation, expiry or policy drift before snapshot access', async () => {
  const c = parseBonusIssueSourceConfig(config(), {}), now = () => '2026-12-03T03:00:00.000Z';
  let loaded:Awaited<ReturnType<typeof loadNativeRuntimePolicy>> = {binding:c.binding,policy:{schema_version:'anygrok.native-runtime.v2',profile:'bonus_issue',base_url:c.native_base_url,environment:c.binding.environment,instance:c.binding.instance,epoch:c.binding.epoch,native_commit:c.binding.native_commit,native_artifact_sha256:c.binding.native_artifact_sha256,manifest_path:c.runtime_policy_path,credential_version_ref:c.credential_version_ref,groups:{official:'1',market:'2',quarantine:'3'},access_profiles:{},allow_private_http:false},capabilities:{binding:c.binding,scopes:['native.bonus.issue'],expiresAt:'2026-12-03T04:00:00.000Z',manifestDigest:'current'}};
  const load = vi.fn(async () => structuredClone(loaded)), readSnapshot = vi.fn(async () => ({demo: false}) as PlatformState);
  const deps = {readSnapshot, lookup: async () => undefined, journal: {loadPlan: async () => undefined, loadCapture: async () => undefined}, publicKeys: {}, now, loadPolicy: load};
  const source = await buildBonusIssueSource(c, deps);
  await source.preflight(['native_bonus_credit_receipt']); await source.preflight(['native_bonus_credit_receipt']);
  expect(load).toHaveBeenCalledTimes(3); expect(readSnapshot).toHaveBeenCalledTimes(2);
  loaded = {...loaded, capabilities: {...loaded.capabilities, manifestDigest: 'revoked-or-replaced'}};
  await expect(source.preflight(['native_bonus_credit_receipt'])).rejects.toThrow(); expect(readSnapshot).toHaveBeenCalledTimes(2);
  for (const changed of [{...loaded, capabilities: {...loaded.capabilities, expiresAt: now()}}, {...loaded, policy: {...loaded.policy, credential_version_ref: 'different'}}, {...loaded, policy: {...loaded.policy, base_url: 'https://other.example.invalid/'}}, {...loaded, capabilities: {...loaded.capabilities, scopes: ['native.read']}}]) {
   await expect(buildBonusIssueSource(c, {...deps, loadPolicy: vi.fn(async () => changed) as typeof loadNativeRuntimePolicy})).rejects.toThrow('CURRENT_CAPABILITY_REJECTED');
  }
  load.mockRejectedValueOnce(Error('operator removed current manifest'));
  await expect(source.preflight(['native_bonus_credit_receipt'])).rejects.toThrow(); expect(readSnapshot).toHaveBeenCalledTimes(2);
 });
});
