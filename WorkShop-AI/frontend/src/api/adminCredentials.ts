import { apiFileRequest, cachedApiRead } from './client';
import type { Credential, Pagination, ProviderProfile } from '../types/api';

// Management-only fields are optional: public credential responses omit them.
export interface AdminCredential extends Credential {
  mimeType?: string | null;
  sizeBytes?: number | null;
  rejectionReason?: string | null;
}
export const adminCredentialsApi = {
  providers: (page: number, status: string, signal: AbortSignal) => {
    const query = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) query.set('verificationStatus', status);
    return cachedApiRead<{ providers: ProviderProfile[]; pagination: Pagination }>(`/providers?${query}`, signal);
  },
  provider: (id: string, signal: AbortSignal) => cachedApiRead<{ provider: ProviderProfile }>(`/providers/${encodeURIComponent(id)}`, signal),
  credentials: (id: string, page: number, signal: AbortSignal) => cachedApiRead<{ credentials: AdminCredential[]; pagination: Pagination }>(`/providers/${encodeURIComponent(id)}/credentials?page=${page}&limit=20`, signal),
  file: (providerId: string, credentialId: string, signal: AbortSignal) => apiFileRequest(`/providers/${encodeURIComponent(providerId)}/credentials/${encodeURIComponent(credentialId)}/file`, signal),
};

export function credentialFilename(disposition: string | null, fallback: string) {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disposition?.match(/filename="([^"]*)"|filename=([^;]+)/i);
  let name = encoded || plain?.[1] || plain?.[2]?.trim() || fallback;
  try { name = decodeURIComponent(name); } catch { /* Keep a malformed filename readable. */ }
  return name.replace(/[\\/\x00-\x1f\x7f]/g, '_').trim() || 'credential';
}
