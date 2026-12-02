import { createHash } from 'node:crypto';

export const SECRET_CONTENT_MAX_BYTES = 1024 * 1024;
export const SECRET_LOG_MAX_BYTES = 4096;
export const SECRET_CONTENT_MAX_FINDINGS = 128;
export type SecretContentRule = 'cookie' | 'oauth_parameter' | 'token_assignment' | 'authorization' | 'jwt' | 'private_key' | 'recognized_token' | 'credential_value_limit';
export interface SecretContentFinding { readonly line: number; readonly rule: SecretContentRule; readonly digest: string; }
export interface SecretContentInspection {
    readonly safe: boolean;
    readonly code: 'secret_content' | 'content_too_large' | null;
    readonly digest: string;
    readonly count: number;
    readonly findings: readonly SecretContentFinding[];
    /** Exact invalid placeholder values, not a test-file or directory exemption. Still unsafe at runtime. */
    readonly syntheticFindings: readonly SecretContentFinding[];
    readonly findingsTruncated: boolean;
}
export interface SecretContentAudit { readonly content_digest: string; readonly secret_content_count: number; readonly secret_content_code: 'SECRET_CONTENT_DETECTED' | 'SECRET_CONTENT_LIMIT'; }
interface Span { start: number; end: number; rule: SecretContentRule; synthetic: boolean; }
interface Analysis { inspection: SecretContentInspection; spans: Span[]; }
const auditFacts = new WeakMap<object, Readonly<SecretContentAudit>>();
const PLACEHOLDER = /^(?:SYNTHETIC_ONLY_NOT_VALID_[A-Z0-9_]+|DEMO_ONLY_NOT_VALID_[A-Z0-9_]+|SECRET_[A-Z0-9_]*CANARY|[A-Z0-9_]*_CANARY|SYNTHETIC_[A-Z0-9_]*TOKEN|sk_synthetic_invalid_[a-z0-9_]{16,128})$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function hash(value: string | Buffer): string { return 'sha256:' + createHash('sha256').update(value).digest('hex'); }
function placeholder(value: string): boolean { return PLACEHOLDER.test(value); }
function reference(value: string): boolean {
    return /^(?:<[^<>\r\n]{1,100}>|\[(?:REDACTED(?::[a-z_]+)?|secret|token|code|placeholder)\]|\$\{[A-Za-z0-9_.:-]+\}|\$[A-Z][A-Z0-9_]*|[A-Za-z_$][A-Za-z0-9_$]*(?:\??\.[A-Za-z_$][A-Za-z0-9_$]*)+|(?:env:|secret-ref:)[A-Za-z0-9_./:-]+)$/i.test(value);
}
function opaque(value: string, minimum = 12): boolean {
    // Contextual assignments only: never classify a bare UUID, monetary decimal or arbitrary alphanumeric identifier.
    if (reference(value) || UUID.test(value) || /^[+-]?[0-9]+(?:\.[0-9]+)?$/.test(value)) return false;
    if (placeholder(value)) return true;
    return value.length >= minimum && /^[A-Za-z0-9_~+/.%=-]+$/.test(value) && /[A-Za-z]/.test(value) && /[0-9_~+/.%=-]/.test(value) && !/^[A-Z][A-Z0-9_]*$/.test(value);
}
function jwt(value: string): boolean {
    const pieces = value.split('.');
    if (pieces.length !== 3 || pieces[0]!.length < 8 || pieces[0]!.length > 2048 || pieces[1]!.length < 2 || pieces[2]!.length < 8 || !pieces.every(piece => /^[A-Za-z0-9_-]+$/.test(piece))) return false;
    try { const header: unknown = JSON.parse(Buffer.from(pieces[0]!, 'base64url').toString('utf8')); return !!header && typeof header === 'object' && !Array.isArray(header) && typeof (header as Record<string, unknown>).alg === 'string'; } catch { return false; }
}
function credentialValue(content: string, start: number): { start: number; end: number; value: string; quoted: boolean } {
    const quote = content[start], quoted = quote === '"' || quote === "'" || quote === '`';
    let end = quoted ? start + 1 : start;
    for (; end < content.length; end++) {
        const char = content[end]!;
        if (char === '\r' || char === '\n' || quoted && char === quote || !quoted && /[\s,;\]})<>"'`&]/.test(char)) break;
        if (quoted && char === '\\' && end + 1 < content.length && content[end + 1] !== '\r' && content[end + 1] !== '\n') end++;
    }
    const valueStart = quoted ? start + 1 : start;
    return { start: valueStart, end, value: content.slice(valueStart, end), quoted };
}
function cookieValue(value: string): { detected: boolean; synthetic: boolean } {
    // A header name in explanatory prose is not a cookie. Require at least one actual name=value pair.
    let detected = false, synthetic = true;
    for (const pair of value.split(';')) {
        const equal = pair.indexOf('='); if (equal < 1) continue;
        const name = pair.slice(0, equal).trim(), actual = pair.slice(equal + 1).trim().replace(/^['"]|['"]$/g, '');
        if (!/^[!#$%&'*+.^_`|~A-Za-z0-9-]+$/.test(name) || !actual || !/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/.test(actual) || reference(actual)) continue;
        if (/^(?:path|domain|expires|max-age|samesite|priority)$/i.test(name)) continue;
        detected = true; synthetic = synthetic && placeholder(actual);
    }
    return { detected, synthetic: detected && synthetic };
}
function analyze(content: string): Analysis {
    // Do not traverse or hash attacker-controlled suffixes beyond the hard admission bound.
    if (content.length > SECRET_CONTENT_MAX_BYTES || Buffer.byteLength(content, 'utf8') > SECRET_CONTENT_MAX_BYTES) {
        const prefix = Buffer.from(content.slice(0, SECRET_CONTENT_MAX_BYTES), 'utf8').subarray(0, SECRET_CONTENT_MAX_BYTES);
        const digest = hash(Buffer.concat([Buffer.from('secret-content:over-limit:' + content.length + ':'), prefix]));
        return { inspection: { safe: false, code: 'content_too_large', digest, count: 0, findings: [], syntheticFindings: [], findingsTruncated: false }, spans: [] };
    }
    const spans: Span[] = []; let count = 0;
    const seen = new Set<string>();
    function add(start: number, end: number, rule: SecretContentRule, synthetic = false): void {
        if (end <= start) return;
        const key = start + ':' + end;
        if (seen.has(key)) return;
        count++;
        if (spans.length < SECRET_CONTENT_MAX_FINDINGS) { spans.push({ start, end, rule, synthetic }); seen.add(key); }
    }
    // Each pass consumes its recognized value once. No nested/ambiguous repetitions, recursion, or entropy search.
    const assignments = /\b(set-cookie|cookie|authorization|(?:[A-Za-z][A-Za-z0-9_]{0,63}_)?(?:client_secret|code_verifier|authorization_code|oauth_code|access_token|refresh_token|id_token|api_key|api_token|auth_token|token|password)|code)\b["']?[ \t]*[:=][ \t]*/gi;
    for (let match; (match = assignments.exec(content)) !== null;) {
        const name = match[1]!.toLowerCase(), previous = content[match.index - 1];
        if (previous && /[?&#]/.test(previous)) continue; // URL parameters have their own parser below.
        const parsed = credentialValue(content, assignments.lastIndex), value = parsed.value;
        assignments.lastIndex = Math.max(assignments.lastIndex, parsed.end);
        // A header property assigned an unquoted identifier is source syntax, not a Cookie header line.
        if (!parsed.quoted && (name === 'cookie' || name === 'authorization') && /\.headers\.$/.test(content.slice(Math.max(0, match.index - 32), match.index)) && match[0].includes('=') && /^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/.test(value) && /[;,}]/.test(content[parsed.end] ?? '')) continue;
        if (!value || reference(value) || !parsed.quoted && (
            /^[A-Za-z_$][A-Za-z0-9_$]*(?:\??\.[A-Za-z_$][A-Za-z0-9_$]*)+(?:[()[\]?!=+].*)$/.test(value) ||
            /^[A-Za-z_$][A-Za-z0-9_$]*(?:\??\.[A-Za-z_$][A-Za-z0-9_$]*)+[-+][0-9]{1,12}$/.test(value)
        )) continue;
        if (value.length > 8192 && /^[A-Za-z0-9_~+/.%=-]+$/.test(value)) { add(parsed.start, parsed.end, 'credential_value_limit'); continue; }
        if (name === 'cookie' || name === 'set-cookie') {
            // Unquoted HTTP headers run through semicolons; quoted JSON/header assignments end at their quote.
            let end = parsed.end;
            if (!parsed.quoted) { while (end < content.length && !/[\r\n"'`<>]/.test(content[end]!)) end++; }
            const cookie = cookieValue(content.slice(parsed.start, end));
            if (cookie.detected) add(parsed.start, end, 'cookie', cookie.synthetic);
            assignments.lastIndex = end;
        } else if (name === 'authorization') {
            let end = parsed.end; if (!parsed.quoted) { while (end < content.length && !/[\r\n"'`<>,}]/.test(content[end]!)) end++; }
            const actual = content.slice(parsed.start, end).trim(), bearer = /^Bearer[ \t]+([^ \t]+)$/i.exec(actual);
            if (bearer && !reference(bearer[1]!) && bearer[1]!.length >= 8) add(parsed.start, end, 'authorization', placeholder(bearer[1]!));
            assignments.lastIndex = end;
        } else if (/(?:client_secret|code_verifier|authorization_code|oauth_code)$/.test(name)) {
            if (value.length >= 4 && /^[A-Za-z0-9_~+/.%=-]+$/.test(value)) add(parsed.start, parsed.end, 'oauth_parameter', placeholder(value));
        } else if (name === 'code') {
            if (opaque(value, 16) && (placeholder(value) || /[0-9]/.test(value))) add(parsed.start, parsed.end, 'oauth_parameter', placeholder(value));
        } else if (opaque(value)) {
            add(parsed.start, parsed.end, 'token_assignment', placeholder(value));
        }
    }
    // Parse individual callback query/fragment parameters, including percent-encoded parameter names.
    const parameters = /[?&#]([A-Za-z0-9_%.-]{1,80})=/g;
    for (let match; (match = parameters.exec(content)) !== null;) {
        let name: string; try { name = decodeURIComponent(match[1]!).toLowerCase(); } catch { continue; }
        if (!['code', 'code_verifier', 'client_secret', 'authorization_code', 'oauth_code', 'access_token', 'refresh_token', 'id_token'].includes(name)) continue;
        const start = parameters.lastIndex; let end = start;
        while (end < content.length && !/[\s&#"'`<>\]})]/.test(content[end]!)) end++;
        parameters.lastIndex = end;
        let value: string; try { value = decodeURIComponent(content.slice(start, end)); } catch { value = content.slice(start, end); }
        // An escaped source-code quote after an empty URL builder is syntax, not a parameter value.
        if (value === '\\' && /["'`]/.test(content[end] ?? '')) continue;
        if (value && !reference(value)) add(start, end, 'oauth_parameter', placeholder(value));
    }
    // Tokenize once before checking JWT structure; a repeated eyJ-prefix without dots must not rescan suffixes.
    const words = /[A-Za-z0-9_.-]+/g;
    for (let match; (match = words.exec(content)) !== null;) {
        const offset = match[0].indexOf('eyJ');
        if (offset >= 0) {
            const value = match[0].slice(offset);
            if (jwt(value)) add(match.index + offset, words.lastIndex, 'jwt');
            else if (/^eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{8192,}/.test(value)) add(match.index + offset, words.lastIndex, 'credential_value_limit');
        }
    }
    const tokens = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g;
    for (let match; (match = tokens.exec(content)) !== null;) add(match.index, tokens.lastIndex, 'recognized_token');
    // Exact invalid key fixtures remain unsafe at runtime; only scanner classification separates them.
    const syntheticKeys = /\bsk_synthetic_invalid_[a-z0-9_]{16,128}\b(?![A-Za-z0-9_./~+%=-])/g;
    for (let match; (match = syntheticKeys.exec(content)) !== null;) add(match.index, syntheticKeys.lastIndex, 'recognized_token', true);
    const pem = /-----BEGIN (PRIVATE KEY|RSA PRIVATE KEY|DSA PRIVATE KEY|EC PRIVATE KEY|OPENSSH PRIVATE KEY|ENCRYPTED PRIVATE KEY)-----/g;
    for (let match; (match = pem.exec(content)) !== null;) {
        const closing = '-----END ' + match[1]! + '-----', found = content.indexOf(closing, pem.lastIndex), end = found < 0 ? content.length : found + closing.length;
        const body = content.slice(pem.lastIndex, found < 0 ? content.length : found).trim();
        add(match.index, end, 'private_key', body === 'SYNTHETIC_ONLY_NOT_VALID_PRIVATE_KEY'); pem.lastIndex = end;
    }
    spans.sort((a, b) => a.start - b.start || b.end - a.end || a.rule.localeCompare(b.rule));
    let cursor = 0, line = 1; const findings: SecretContentFinding[] = [], syntheticFindings: SecretContentFinding[] = [];
    for (const span of spans) {
        for (; cursor < span.start; cursor++) if (content[cursor] === '\n') line++;
        const finding = { line, rule: span.rule, digest: hash(content.slice(span.start, span.end)) };
        findings.push(finding); if (span.synthetic) syntheticFindings.push(finding);
    }
    return { inspection: { safe: count === 0, code: count ? 'secret_content' : null, digest: hash(content), count, findings, syntheticFindings, findingsTruncated: count > spans.length }, spans };
}
/** Bounded literal credential detection. Results deliberately contain no matched text or offsets. */
export function inspectSecretContent(content: string): SecretContentInspection { return analyze(content).inspection; }
/** Scanner-only bounded window coordinates. No matched values; never include these internal coordinates in CLI output. */
export function inspectSecretContentRanges(content: string): { inspection: SecretContentInspection; ranges: readonly Readonly<Span>[] } {
    const result = analyze(content); return { inspection: result.inspection, ranges: result.spans };
}
/** Whole-value fail-closed redaction on input/output limits; never truncates through an unexamined token. */
export function redactSecretContent(content: string, options: { maxBytes?: number } = {}): string {
    const maxBytes = options.maxBytes ?? SECRET_LOG_MAX_BYTES;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > SECRET_CONTENT_MAX_BYTES) throw new RangeError('INVALID_SECRET_CONTENT_LIMIT');
    if (content.length > maxBytes || Buffer.byteLength(content, 'utf8') > maxBytes) return '[REDACTED:content_too_large]';
    const { inspection, spans } = analyze(content);
    if (inspection.findingsTruncated) return '[REDACTED:match_limit]';
    if (!spans.length) return content;
    const output: string[] = []; let cursor = 0;
    for (const span of spans) {
        if (span.end <= cursor) continue;
        if (span.start >= cursor) output.push(content.slice(cursor, span.start), '[REDACTED:' + span.rule + ']');
        cursor = span.end;
    }
    output.push(content.slice(cursor));
    const result = output.join(''); return Buffer.byteLength(result, 'utf8') > maxBytes ? '[REDACTED:output_limit]' : result;
}
/** The private side channel carries only safe audit metadata, never request values. */
export function attachSecretContentAudit(error: object, inspection: SecretContentInspection): void {
    if (inspection.safe) return;
    auditFacts.set(error, Object.freeze({ content_digest: inspection.digest, secret_content_count: inspection.count, secret_content_code: inspection.code === 'content_too_large' ? 'SECRET_CONTENT_LIMIT' : 'SECRET_CONTENT_DETECTED' }));
}
export function readSecretContentAudit(error: unknown): Readonly<SecretContentAudit> | undefined {
    return typeof error === 'object' && error !== null ? auditFacts.get(error) : undefined;
}
