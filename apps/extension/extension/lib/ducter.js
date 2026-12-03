/**
 * Ducter desktop daemon access, always through the Native Messaging bridge
 * (loopback, no token, keys never enter Chrome).
 */
import { NATIVE_HOST_NAME } from './types.js';
import { sendNativeMessageWithTimeout } from './clients.js';

export async function fetchDucterStatus(settings, timeoutMs = 3500) {
  try {
    const resp = await sendNativeMessageWithTimeout(
      NATIVE_HOST_NAME,
      { action: 'ducter_status', baseUrl: settings.ducterBaseUrl, timeoutMs: Math.max(1200, timeoutMs - 500) },
      timeoutMs
    );
    if (resp && resp.ok) return { online: true, partners: resp.partners || [], version: resp.version || '', via: 'bridge' };
    return { online: false, partners: [], reason: resp?.error || 'bridge', via: 'bridge' };
  } catch (err) {
    return { online: false, partners: [], reason: String(err?.message || err), via: 'bridge' };
  }
}

/**
 * @param {object} settings
 * @param {{ text: string, note?: string, url?: string, title?: string, partner?: string, clientId: string }} share
 */
export async function shareToDucter(settings, share) {
  const resp = await sendNativeMessageWithTimeout(
    NATIVE_HOST_NAME,
    { action: 'ducter_share', baseUrl: settings.ducterBaseUrl, timeoutMs: 8000, ...share },
    9000
  );
  if (!resp?.ok) throw new Error(resp?.error || '发给伙伴失败');
  return resp;
}

export async function listLocalSkills() {
  try {
    const resp = await sendNativeMessageWithTimeout(NATIVE_HOST_NAME, { action: 'list_local_skills', timeoutMs: 4000 }, 4500);
    return { ok: Boolean(resp?.ok), skills: Array.isArray(resp?.skills) ? resp.skills : [], error: resp?.error || '' };
  } catch (err) {
    return { ok: false, skills: [], error: String(err?.message || err) };
  }
}

export function makeShareClientId() {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `ext-${Date.now().toString(36)}-${rnd}`.slice(0, 64);
}
