import {describe, expect, it} from 'vitest';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, writeFile, readdir, stat, rm, symlink, lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {FileBonusIssueJournal} from './bonus-issue-journal.js';
import {buildBonusIssuePlan, type BonusIssuePlan, type BonusIssueCapture} from './bonus-issue-types.js';

const now = '2026-12-03T03:00:00.000Z';
const key = Buffer.alloc(32, 7);
function plan(commandId: string = randomUUID(), amount = '10'): BonusIssuePlan {
 return buildBonusIssuePlan({kind: 'native_bonus_issue', dispatch_protocol: 'original_http_single_dispatch_v1', command_id: commandId, native_user_ref: '12', native_actor_ref: 'synthetic-writer', credential_version_ref: 'synthetic-v1', native_contract_digest: 'sha256:' + 'a'.repeat(64), native_instance: 'synthetic', native_epoch: '1', idempotency_key: 'bonus/' + commandId, native_amount: amount}, {admissionId: 'b17a4ce3-84d9-4562-bd4e-a954e8ea20f0', writerInstanceId: '38f7a60a-fc54-44fe-a093-f5cb56f23c88', environment: 'synthetic', requestedAt: now});
}
function capture(p: BonusIssuePlan, raw = Buffer.from('{"code":0,"data":{"id":12}}')): BonusIssueCapture {
 return {plan: p, sourceRef: 'native-response-sha256:' + createHash('sha256').update(raw).digest('hex'), httpStatus: 200, responseBodyBase64: raw.toString('base64'), observedAt: now};
}
function operation(p: BonusIssuePlan, fingerprint = 'synthetic-first-fingerprint') {return {operationId: p.commandId, actor: p.actor, idempotencyKey: p.idempotencyKey, fingerprint};}
async function fixture() {
 const root = await mkdtemp(path.join(tmpdir(), 'bonus-journal-')), directory = path.join(root, 'private'), filePath = path.join(directory, 'bonus.runtimestate'), opened: FileBonusIssueJournal[] = [];
 return {root, directory, filePath, async open(readOnly = false, integrityKey = key) {const j = await FileBonusIssueJournal.open({filePath, rootPath: directory, integrityKey, readOnly}); opened.push(j); return j;}, async cleanup() {for (const j of opened) j.close(); await rm(root, {recursive: true, force: true});}};
}

describe('FileBonusIssueJournal real local filesystem', () => {
 it('reopens permanent plans, original captures and first dispatch fingerprint without any resend reservation', async () => {
  const f = await fixture(); try {
   const p = plan(), c = capture(p), j = await f.open();
   expect(await j.dispatchStore.reserve(operation(p))).toBe('conflict');
   expect(await j.reservePlan(p)).toBe('reserved');
   expect(await j.dispatchStore.reserve(operation(p))).toBe('reserved'); await j.saveCapture(c); j.close();
   const reopened = await f.open(); expect(await reopened.reservePlan(p)).toBe('duplicate');
   expect(await reopened.dispatchStore.reserve(operation(p))).toBe('duplicate');
   expect(await reopened.dispatchStore.reserve(operation(p, 'different-fingerprint'))).toBe('conflict');
   expect(await reopened.loadPlan(p.commandId)).toEqual(p); expect(await reopened.loadCapture(p.commandId)).toEqual(c);
   const loaded = (await reopened.loadPlan(p.commandId))!; loaded.actor = 'changed'; expect(await reopened.loadPlan(p.commandId)).toEqual(p);
  } finally {await f.cleanup();}
 }, 40000);
 it('fences duplicate actor/key and modified plans, and rejects arbitrary or mismatched dispatches', async () => {
  const f = await fixture(); try {
   const j = await f.open(), p = plan(); expect(await j.reservePlan(p)).toBe('reserved');
   expect(await j.reservePlan(p)).toBe('duplicate'); expect(await j.reservePlan(plan(p.commandId, '11'))).toBe('conflict');
   const other = plan(); await expect(j.reservePlan({...other, actor: p.actor, idempotencyKey: p.idempotencyKey})).rejects.toThrow();
   expect(await j.dispatchStore.reserve({...operation(p), actor: 'another-writer'})).toBe('conflict');
   expect(await j.dispatchStore.reserve({...operation(p), idempotencyKey: other.idempotencyKey})).toBe('conflict');
   expect(await j.dispatchStore.reserve(operation(other))).toBe('conflict');
   expect(await j.dispatchStore.reserve(operation(p))).toBe('reserved');
   expect(await j.dispatchStore.reserve(operation(p))).toBe('duplicate');
   expect(await j.loadPlan(p.commandId)).toEqual(p);
  } finally {await f.cleanup();}
 }, 40000);
 it('rejects wrong HMAC, tampering, missing initialization marker and missing initialized permanent state', async () => {
  const f = await fixture(); try {
   const j = await f.open(), p = plan(); await j.reservePlan(p); j.close();
   await expect(f.open(false, Buffer.alloc(32, 8))).rejects.toThrow('INTEGRITY');
   const original = await readFile(f.filePath, 'utf8'), envelope = JSON.parse(original); envelope.payload.plans[p.commandId].actor = 'changed'; await writeFile(f.filePath, JSON.stringify(envelope));
   await expect(f.open(true)).rejects.toThrow('INTEGRITY'); await writeFile(f.filePath, original);
   const marker = f.filePath + '.initialized'; await rm(marker); await expect(f.open()).rejects.toThrow('INITIALIZATION_UNKNOWN');
   await writeFile(marker, 'permanent-original-bonus-issue-journal-v1', {mode: 0o600}); await rm(f.filePath);
   await expect(f.open()).rejects.toThrow('MISSING_PERMANENT_STATE'); await expect(stat(f.filePath)).rejects.toMatchObject({code: 'ENOENT'});
  } finally {await f.cleanup();}
 }, 40000);
 it('read-only opens and reads without initialization, lock files or writes and rejects every mutation', async () => {
  const f = await fixture(); try {
   const missing = path.join(f.root, 'missing', 'nested', 'bonus.runtimestate');
   await expect(FileBonusIssueJournal.open({filePath: missing, integrityKey: key, readOnly: true})).rejects.toThrow();
   await expect(stat(path.join(f.root, 'missing'))).rejects.toMatchObject({code: 'ENOENT'});
   const j = await f.open(), p = plan(), c = capture(p); await j.reservePlan(p); await j.saveCapture(c); j.close();
   const before = await readFile(f.filePath), marker = await readFile(f.filePath + '.initialized'), names = await readdir(f.directory), modified = (await stat(f.filePath)).mtimeMs;
   const ro = await f.open(true); expect(await ro.loadPlan(p.commandId)).toEqual(p); expect(await ro.loadCapture(p.commandId)).toEqual(c);
   await expect(ro.reservePlan(p)).rejects.toThrow('READ_ONLY'); await expect(ro.saveCapture(c)).rejects.toThrow('READ_ONLY'); await expect(ro.dispatchStore.reserve(operation(p))).rejects.toThrow('READ_ONLY');
   expect(await readFile(f.filePath)).toEqual(before); expect(await readFile(f.filePath + '.initialized')).toEqual(marker); expect(await readdir(f.directory)).toEqual(names); expect((await stat(f.filePath)).mtimeMs).toBe(modified);
   ro.close(); await expect(ro.loadPlan(p.commandId)).rejects.toThrow('CLOSED');
  } finally {await f.cleanup();}
 }, 40000);
 it('keeps captures immutable and exact-plan bound, verifies raw hashes and enforces capture and journal budgets', async () => {
  const f = await fixture(); try {
   const j = await f.open(), p = plan(), c = capture(p); await j.reservePlan(p);
   await expect(j.saveCapture(capture(plan()))).rejects.toThrow('WITHOUT_RESERVATION');
   await expect(j.saveCapture(capture(plan(p.commandId, '11')))).rejects.toThrow('WITHOUT_RESERVATION');
   await expect(j.saveCapture({...c, sourceRef: 'native-response-sha256:' + 'b'.repeat(64)})).rejects.toThrow();
   await j.saveCapture(c); await j.saveCapture(c);
   await expect(j.saveCapture(capture(p, Buffer.from('{"changed":true}')))).rejects.toThrow('CAPTURE_CONFLICT');
   const bigPlan = plan(); await j.reservePlan(bigPlan); await j.saveCapture(capture(bigPlan, Buffer.alloc(1048576, 32)));
   await expect(j.saveCapture(capture(bigPlan, Buffer.alloc(1048577, 32)))).rejects.toThrow();
   expect(await j.loadCapture(p.commandId)).toEqual(c); j.close();
   await writeFile(f.filePath, Buffer.alloc(8388609, 32)); await expect(f.open(true)).rejects.toThrow('FULL');
  } finally {await f.cleanup();}
 }, 40000);
 it('rejects a real Windows junction or symlink ancestor for both writable and read-only opens', async () => {
  const f = await fixture(); try {
   const j = await f.open(); j.close(); const alias = path.join(f.root, 'linked');
   await symlink(f.directory, alias, process.platform === 'win32' ? 'junction' : 'dir'); expect((await lstat(alias)).isSymbolicLink()).toBe(true);
   const filePath = path.join(alias, 'bonus.runtimestate');
   await expect(FileBonusIssueJournal.open({filePath, integrityKey: key})).rejects.toThrow();
   await expect(FileBonusIssueJournal.open({filePath, integrityKey: key, readOnly: true})).rejects.toThrow('UNSAFE_PATH');
  } finally {await f.cleanup();}
 }, 40000);
});
