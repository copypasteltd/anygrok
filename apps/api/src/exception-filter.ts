import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import { PlatformError } from '@anygrok/domain';
/** Nest owns the Fastify exception layer. Do not install a competing raw error handler. */
export class PlatformExceptionFilter implements ExceptionFilter {
    catch(error: unknown, host: ArgumentsHost): void {
        const reply = host.switchToHttp().getResponse<FastifyReply>();
        if (reply.sent)
            return;
        const platform = error instanceof PlatformError ? error : null;
        const issues = error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues) ? error.issues as Array<{
            path?: unknown;
            code?: unknown;
        }> : null;
        const http = error instanceof HttpException ? error.getStatus() : undefined;
        const status = platform?.httpStatus ?? (issues ? 422 : http ?? 500);
        const code = platform?.code ?? (issues ? 'VALIDATION_ERROR' : status === 404 ? 'NOT_FOUND' : status === 429 ? 'RATE_LIMITED' : status < 500 ? 'REQUEST_REJECTED' : 'INTERNAL_ERROR');
        const effect = platform?.effectState ?? (status >= 500 ? 'unknown' : 'none');
        const id = reply.getHeader('x-request-id');
        const requestId = typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) ? id : randomUUID();
        reply.code(status).header('cache-control', 'no-store').send({ error: { code, message: platform?.message.slice(0, 300) ?? (issues ? 'Request did not match the contract' : status < 500 ? 'Request was rejected' : 'Internal operation failed'), request_id: requestId, operation_id: null, effect_state: effect, retry: effect === 'unknown' ? 'query_original_operation' : 'never', details: (issues ?? []).slice(0, 16).map(i => ({ field: Array.isArray(i.path) ? i.path.map(String).join('.') : null, reason_code: typeof i.code === 'string' ? i.code : 'INVALID_VALUE' })) } });
    }
}
Catch()(PlatformExceptionFilter);

