export const sessionEvent = 'anygrok-session-changed';
export function notifySessionChanged(reason: 'login' | 'logout' | 'recovery' | 'revoked' | 'step_up' = 'login') {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(sessionEvent, { detail: { reason } }));
    try { const channel = new BroadcastChannel('anygrok-session'); channel.postMessage({ type: 'session_changed', reason }); channel.close(); } catch { /* unavailable: pageshow/focus still revalidate */ }
}
