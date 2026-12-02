import { createHash } from 'node:crypto';
export function deterministicIds(namespace = 'fixture') { let n = 0; return () => { const h = createHash('sha256').update(namespace + ':' + String(++n)).digest('hex'); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32); }; }
export function fixedClock(start = '2026-12-02T00:00:00.000Z') { let value = Date.parse(start); return { now: () => new Date(value).toISOString(), advance: (ms: number) => { value += ms; } }; }
export function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }

