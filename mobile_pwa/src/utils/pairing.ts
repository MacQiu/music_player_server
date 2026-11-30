import { saveApiToken, saveServerUrl } from '../api/client';

export interface PairingPayload {
  serverUrl: string;
  apiToken: string;
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function parsePairingData(raw: string): PairingPayload | null {
  if (!raw) return null;
  let encoded = raw.trim();
  const hashIdx = encoded.indexOf('#pair=');
  if (hashIdx >= 0) {
    encoded = encoded.slice(hashIdx + 6);
  } else if (encoded.startsWith('pair=')) {
    encoded = encoded.slice(5);
  }
  encoded = encoded.split('&')[0].trim();
  if (!encoded) return null;

  try {
    const parsed = JSON.parse(decodeBase64Url(encoded));
    if (!parsed || typeof parsed.u !== 'string') return null;
    const serverUrl = parsed.u.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(serverUrl)) return null;
    const apiToken = typeof parsed.t === 'string' ? parsed.t.trim() : '';
    return { serverUrl, apiToken };
  } catch {
    return null;
  }
}

export async function applyPairing(payload: PairingPayload): Promise<void> {
  await saveServerUrl(payload.serverUrl);
  await saveApiToken(payload.apiToken);
}

export async function consumePairingFromHash(): Promise<boolean> {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#pair=')) return false;
  const payload = parsePairingData(hash);
  // Always strip the pairing fragment from the URL bar / history immediately.
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if (!payload) return false;
  await applyPairing(payload);
  return true;
}
