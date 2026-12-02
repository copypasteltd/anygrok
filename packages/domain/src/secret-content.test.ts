import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inspectSecretContent, redactSecretContent, readSecretContentAudit, SECRET_CONTENT_MAX_BYTES, SECRET_LOG_MAX_BYTES, SECRET_CONTENT_MAX_FINDINGS } from './secret-content.js';
import { auditFixture } from './audit-test-fixtures.js';
import { readDeniedAuditIntent } from './audit-service.js';
import { PlatformError, type Actor } from './types.js';
import { createDemoUser } from './state.js';
import { createTelemetry, type TelemetryConfig, type ExportRequest } from '../../../apps/api/src/telemetry.js';

// All positive payloads are generated from deliberately invalid synthetic material; never real credentials.
const synthetic = (name: string) => 'SYNTHETIC_ONLY_NOT_VALID_' + name;
const recognizable = () => 'gh' + 'p_' + '0'.repeat(36);
const signedShape = () => [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ synthetic: true, sub: 'not-a-user' })).toString('base64url'), Buffer.from('synthetic-signature-not-valid').toString('base64url')].join('.');
const ticketBody = (message = 'Please review the payment status.') => ({ category: 'billing', subject: 'Receipt question', message, references: [] });
function failure(work: () => unknown): PlatformError { try { work(); } catch (error) { expect(error).toBeInstanceOf(PlatformError); return error as PlatformError; } throw new Error('EXPECTED_SAFE_REJECTION'); }

describe('U30/W50 bounded literal credential-content policy', () => {
    it('allows ordinary explanatory prose, UUIDs, decimals and unrelated long identifiers', () => {
        const samples = ['I forgot my password. Please help me reset it.', 'Cookie and Set-Cookie are HTTP headers; never paste their values.', 'OAuth code, code_verifier and client_secret must stay in the approved credential store.', 'Bearer JWT describes an authorization scheme, not a value.', 'code = 200; amount = 1234567890.123456789; token = 12345678901234567890;', 'tracking = 0123456789abcdefghijklmnopqrstuvwxyz; password policy: use at least twelve characters.', 'request_id=' + randomUUID(), 'api_key = process.env.API_KEY', 'client_secret=<client-secret>', 'https://app.example.invalid/callback?error=access_denied&state=approved'];
        for (const sample of samples) { expect(inspectSecretContent(sample).safe).toBe(true); expect(redactSecretContent(sample)).toBe(sample); }
    });

    it('does not mistake real minified token-index arithmetic for assigned credentials', () => {
        const expressions = ["t.tokens.length-1"];
        expect(expressions).toHaveLength(1);
        for (const expression of expressions) {
            const source = '{ marker: n, length: s.length, token: ' + expression + ', end: -1, open: s.can_open }';
            expect(inspectSecretContent(source).safe).toBe(true); expect(redactSecretContent(source)).toBe(source);
            // Quoting makes this a literal rather than a symbolic arithmetic expression.
            expect(inspectSecretContent('access_token=\"' + expression + '\"').safe).toBe(false);
        }
    });

    it('passes source URL builders and symbolic references but never suppresses actual adjacent callback credentials', () => {
        const samples = ['const url = \"/callback?code=\" + encodeURIComponent(code);', 'const token = process.env.API_TOKEN;', '{ lease_token: run.lease_token ? mappedId(String(run.lease_token)) : null }', 'request.headers.cookie=secret;request.headers.authorization=secret;', 'OAuth callback uses code_verifier from a protected server session.'];
        for (const source of samples) expect(inspectSecretContent(source).safe).toBe(true);
        for (const source of samples) {
            const actual = source + '\nhttps://app.example.invalid/callback?code=' + synthetic('ADJACENT');
            expect(inspectSecretContent(actual).safe).toBe(false); expect(redactSecretContent(actual)).not.toContain(synthetic('ADJACENT'));
        }
    });

    it('keeps contextual synthetic OAuth literals and real credential shapes unsafe regardless of a code wrapper', () => {
        for (const value of ['demo-code', 'fixture-code', synthetic('LITERAL'), recognizable()]) {
            const source = 'complete({ authorization_code: \"' + value + '\", state: id });';
            expect(inspectSecretContent(source).safe).toBe(false); expect(redactSecretContent(source)).not.toContain(value);
        }
        const headerAssignment = 'request.headers.cookie=\"session=' + synthetic('INDEX_COOKIE') + '\";';
        expect(inspectSecretContent(headerAssignment).safe).toBe(false); expect(redactSecretContent(headerAssignment)).not.toContain(synthetic('INDEX_COOKIE'));
        const actual = 'Cookie: session=' + synthetic('INDEX_COOKIE') + '\n/callback?code=' + synthetic('INDEX_CODE') + '\nBearer ' + signedShape();
        expect(inspectSecretContent(actual).safe).toBe(false); expect(redactSecretContent(actual)).not.toContain(synthetic('INDEX_COOKIE')); expect(redactSecretContent(actual)).not.toContain(synthetic('INDEX_CODE'));
    });

    it('detects Cookie/Set-Cookie header and JSON assignments and redacts every cookie value', () => {
        const value = synthetic('COOKIE');
        for (const sample of ['Cookie: session=' + value + '; preference=' + value, 'Set-Cookie: session=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax', JSON.stringify({ Cookie: 'session=' + value })]) {
            const result = inspectSecretContent(sample); expect(result.findings.some(item => item.rule === 'cookie')).toBe(true); expect(result.syntheticFindings).toHaveLength(result.findings.length);
            const redacted = redactSecretContent(sample); expect(redacted).not.toContain(value); expect(redacted).toContain('[REDACTED:cookie]'); expect(inspectSecretContent(redacted).safe).toBe(true);
            expect(JSON.stringify(result)).not.toContain(value);
        }
    });

    it('detects OAuth assignments and callback query/fragment values including encoded keys', () => {
        const value = synthetic('OAUTH');
        const samples = ['code=' + value, 'code_verifier = "' + value + '"', 'client_secret: "' + value + '"', 'https://app.example.invalid/callback?code=' + value + '&state=safe', '/oauth/callback#code_verifier=' + value + '&client_secret=' + value, '/callback?%63ode=' + value, '/callback?code=%53YNTHETIC_ONLY_NOT_VALID_OAUTH'];
        for (const sample of samples) { const result = inspectSecretContent(sample); expect(result.safe).toBe(false); expect(result.findings.every(item => item.rule === 'oauth_parameter')).toBe(true); expect(redactSecretContent(sample)).not.toContain(value); }
    });

    it('detects structurally valid JWT/Bearer material and recognizable/contextual token assignments', () => {
        const jwt = signedShape(), token = recognizable();
        for (const sample of ['Bearer ' + jwt, 'Authorization: Bearer ' + jwt, 'build-' + jwt, 'diagnostic token: ' + token, 'access_token="' + synthetic('ACCESS') + '"', 'GITHUB_TOKEN = "' + token + '"', 'password = "' + synthetic('PASSWORD') + '"']) {
            expect(inspectSecretContent(sample).safe).toBe(false); const redacted = redactSecretContent(sample); expect(redacted).not.toContain(jwt); expect(redacted).not.toContain(token); expect(redacted).not.toContain(synthetic('ACCESS')); expect(redacted).not.toContain(synthetic('PASSWORD'));
        }
        expect(inspectSecretContent('eyJ-not-a-jwt.example.identifier').safe).toBe(true);
    });

    it('detects all private PEM envelopes, including incomplete bodies, but permits public-key prose', () => {
        for (const kind of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'OPENSSH PRIVATE KEY', 'ENCRYPTED PRIVATE KEY', 'DSA PRIVATE KEY']) {
            const sample = ['-----BEGIN ' + kind + '-----', synthetic('PRIVATE_KEY'), '-----END ' + kind + '-----'].join('\n');
            const result = inspectSecretContent(sample); expect(result.findings[0]?.rule).toBe('private_key'); expect(result.syntheticFindings).toHaveLength(1); expect(redactSecretContent(sample)).toBe('[REDACTED:private_key]');
            expect(redactSecretContent(sample.split('\n').slice(0, 2).join('\n'))).toBe('[REDACTED:private_key]');
        }
        expect(inspectSecretContent('A public PEM key or certificate is not a private PEM key.').safe).toBe(true);
    });

    it('enforces UTF-8 content/log limits, match caps and deterministic adversarial scanning', () => {
        expect(inspectSecretContent('x'.repeat(SECRET_CONTENT_MAX_BYTES)).safe).toBe(true);
        const large = 'x'.repeat(SECRET_CONTENT_MAX_BYTES + 1), result = inspectSecretContent(large); expect(result.code).toBe('content_too_large'); expect(result.digest).toBe(inspectSecretContent(large).digest); expect(result.count).toBe(0);
        expect(inspectSecretContent('界'.repeat(Math.floor(SECRET_CONTENT_MAX_BYTES / 3) + 1)).code).toBe('content_too_large');
        expect(redactSecretContent('x'.repeat(SECRET_LOG_MAX_BYTES))).toHaveLength(SECRET_LOG_MAX_BYTES); expect(redactSecretContent('界'.repeat(1366))).toBe('[REDACTED:content_too_large]');
        const repeated = Array.from({ length: SECRET_CONTENT_MAX_FINDINGS + 3 }, () => 'code=' + synthetic('LIMIT')).join('\n');
        const capped = inspectSecretContent(repeated); expect(capped.count).toBe(SECRET_CONTENT_MAX_FINDINGS + 3); expect(capped.findings).toHaveLength(SECRET_CONTENT_MAX_FINDINGS); expect(capped.findingsTruncated).toBe(true); expect(redactSecretContent(repeated, { maxBytes: SECRET_CONTENT_MAX_BYTES })).toBe('[REDACTED:match_limit]');
        const adversarial = 'eyJ-'.repeat(SECRET_CONTENT_MAX_BYTES / 4); expect(inspectSecretContent(adversarial).safe).toBe(true);
        expect(() => redactSecretContent('okay', { maxBytes: 0 })).toThrow('INVALID_SECRET_CONTENT_LIMIT');
    });

    it('rejects support message/subject/category before writes and exposes only safe digest/count/code audit facts', () => {
        for (const field of ['message', 'subject', 'category'] as const) {
            const f = auditFixture(), payload = 'Cookie: session=' + synthetic('SUPPORT'), before = JSON.stringify(f.state);
            const error = failure(() => f.engine.execute('createSupportTicket', f.actor, f.input({ ...ticketBody(), [field]: payload })));
            expect(error.code).toBe('SENSITIVE_SUPPORT_CONTENT_REJECTED'); expect(error.httpStatus).toBe(422); expect(error.message).toBe(error.code); expect(JSON.stringify(f.state)).toBe(before);
            const audit = readSecretContentAudit(error); expect(audit).toEqual({ content_digest: inspectSecretContent(payload).digest, secret_content_count: 1, secret_content_code: 'SECRET_CONTENT_DETECTED' }); expect(Object.keys(audit!)).toHaveLength(3);
            const intent = readDeniedAuditIntent(error); expect(intent?.facts).toMatchObject(audit!); expect(JSON.stringify(intent)).not.toContain(synthetic('SUPPORT')); expect(JSON.stringify(error)).not.toContain(payload);
        }
        const f = auditFixture(), error = failure(() => f.engine.execute('createSupportTicket', f.actor, f.input(ticketBody('x'.repeat(SECRET_CONTENT_MAX_BYTES + 1)))));
        expect(error.code).toBe('SUPPORT_CONTENT_LIMIT_EXCEEDED'); expect(error.httpStatus).toBe(413); expect(readSecretContentAudit(error)?.secret_content_code).toBe('SECRET_CONTENT_LIMIT'); expect(Object.keys(f.state.supportTickets)).toHaveLength(0);
    });

    it('allows normal support prose but rejects requester append and staff replies without mutation', () => {
        const f = auditFixture(), created = f.engine.execute('createSupportTicket', f.actor, f.input(ticketBody('I forgot my password. Please help.'))), id = String((created.body as Record<string, unknown>).ticket_id);
        const staff = createDemoUser(f.state, { name: 'Support fixture', subject: 'support-fixture', role: 'operator' }, f.deps.now());
        const actor: Actor = { userId: staff.id, roles: [...staff.roles], audience: 'ops' };
        for (const [op, user] of [['appendSupportMessage', f.actor], ['replySupportTicket', actor]] as const) {
            const request = f.input({ message: 'client_secret=' + synthetic('REPLY') }, id); request.headers['if-match'] = '"' + f.state.supportTickets[id]!.revision + '"';
            const before = JSON.stringify(f.state), error = failure(() => f.engine.execute(op, user, request)); expect(error.code).toBe('SENSITIVE_SUPPORT_CONTENT_REJECTED'); expect(JSON.stringify(f.state)).toBe(before);
        }
    });

    it('scrubs auth values in accepted telemetry resource/route strings without reading/logging request bodies', async () => {
        const token = recognizable(), route = '/api/v1/' + token, endpoint = 'https://telemetry.example.invalid/v1/traces'; const chunks: string[] = [], requests: ExportRequest[] = [];
        const config: TelemetryConfig = { serviceName: 'api', environment: token, instanceId: token, buildVersion: token, routes: [{ method: 'POST', pattern: route }], exporter: { endpoint, allowedEndpoints: [endpoint], environment: token } };
        const telemetry = createTelemetry(config, { destination: { write(chunk: string) { chunks.push(chunk); } }, transport: async request => { requests.push(request); return { status: 200 }; } });
        const untrusted: Record<string, unknown> = { method: 'POST', route_pattern: route, outcome: 'ok' }; Object.defineProperty(untrusted, 'body', { get() { throw new Error('BODY_MUST_NOT_BE_READ'); } });
        telemetry.log('http.complete', untrusted); telemetry.startSpan({ kind: 'http', method: 'POST', routePattern: route }).end(); await telemetry.flush();
        const rendered = chunks.join('') + requests.map(request => request.body).join('') + telemetry.metrics(); expect(rendered).not.toContain(token); expect(rendered).toContain('[REDACTED:recognized_token]'); expect(rendered).not.toContain('BODY_MUST_NOT_BE_READ'); expect(requests).toHaveLength(1); await telemetry.close();
    });
});
