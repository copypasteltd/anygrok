import { Queue, Worker, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
/** Redis is only a wake-up channel. The durable platform store owns claim/dispatch facts. */
export async function createWakeupQueue(redisUrl: string, onTick: () => Promise<void>) {
    const u = new URL(redisUrl);
    if (!['redis:', 'rediss:'].includes(u.protocol) || u.hash)
        throw new Error('Invalid Redis URL');
    if (process.env['NODE_ENV'] === 'production' && u.protocol !== 'rediss:' && process.env['ALLOW_PRIVATE_REDIS_TLS_TERMINATION'] !== 'true')
        throw new Error('Production Redis requires TLS or explicit private TLS termination approval');
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true, lazyConnect: true });
    await connection.connect();
    const name = 'anygrok-platform-wakeup';
    const queue = new Queue(name, { connection });
    const worker = new Worker(name, async () => { await onTick(); }, { connection, concurrency: 1, lockDuration: 60000 });
    worker.on('error', () => { console.error(JSON.stringify({ service: 'anygrok-worker', code: 'QUEUE_WAKEUP_ERROR' })); });
    const options: JobsOptions = { removeOnComplete: 10, removeOnFail: 20, attempts: 3, backoff: { type: 'exponential', delay: 1000 } };
    await queue.upsertJobScheduler('platform-reconcile-tick', { every: 1000 }, { name: 'platform-reconcile-tick', data: { schema_version: 1 }, opts: options });
    return { queue, worker, close: async () => { await worker.close(); await queue.close(); await connection.quit(); } };
}

