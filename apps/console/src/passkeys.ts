import { ApiError, object, text, strings, type JsonRecord } from './api';
/** Only signed authenticator output goes to the server; no client-side verified flag. */
function ceremony(begin: JsonRecord): { id: string; challenge: string; rpID: string } {
    const id = text(begin.ceremony_id, ''), challenge = text(begin.challenge, ''), rpID = text(begin.rp_id, '');
    const expires = Date.parse(text(begin.expires_at, ''));
    if (!id || !/^[A-Za-z0-9_-]+$/.test(challenge) || !rpID || !Number.isFinite(expires) || expires <= Date.now() || begin.user_verification !== 'required') throw new ApiError(200, 'BAD_RESPONSE', '', 'none');
    if (typeof location !== 'undefined' && (location.protocol !== 'https:' || location.hostname !== rpID)) throw new ApiError(503, 'WEBAUTHN_SECURE_ORIGIN_REQUIRED', '', 'none');
    return { id, challenge, rpID };
}
export async function assertPasskey(begin: JsonRecord): Promise<JsonRecord> {
    const c = ceremony(begin);
    const { startAuthentication } = await import('@simplewebauthn/browser');
    try {
        const response = await startAuthentication({ optionsJSON: { challenge: c.challenge, rpId: c.rpID, allowCredentials: strings(begin.allow_credential_ids).map(id => ({ id, type: 'public-key' as const })), userVerification: 'required', timeout: 60000 } });
        return { ceremony_id: c.id, credential_id: response.id, client_data_json: response.response.clientDataJSON, authenticator_data: response.response.authenticatorData, signature: response.response.signature, user_handle: response.response.userHandle ?? null };
    } catch { throw new ApiError(0, 'WEBAUTHN_CANCELLED_OR_FAILED', '', 'none'); }
}
export async function registerPasskey(begin: JsonRecord): Promise<JsonRecord> {
    const c = ceremony(begin), options = object(begin.registration_options);
    if (options.challenge !== c.challenge || object(options.rp).id !== c.rpID || object(options.authenticatorSelection).userVerification !== 'required') throw new ApiError(200, 'BAD_RESPONSE', '', 'none');
    const { startRegistration } = await import('@simplewebauthn/browser');
    try {
        const response = await startRegistration({ optionsJSON: options as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'] });
        return { ceremony_id: c.id, credential_id: response.id, client_data_json: response.response.clientDataJSON, attestation_object: response.response.attestationObject };
    } catch { throw new ApiError(0, 'WEBAUTHN_CANCELLED_OR_FAILED', '', 'none'); }
}
