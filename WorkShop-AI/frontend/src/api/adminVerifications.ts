import { apiRequest, cachedApiRead } from './client';
import type { Pagination } from '../types/api';
import type { AdminCredential } from './adminCredentials';

export type VerificationStatus = 'pending' | 'verified' | 'rejected';
// The submission response intentionally omits credential visibility/updatedAt.
export type SubmissionCredential = Omit<AdminCredential, 'isPublic' | 'updatedAt'> & {
  replacesCredential: null | Pick<AdminCredential, 'id' | 'credentialTypeCode' | 'credentialName' | 'verificationStatus' | 'originalFilename'>;
};
export interface VerificationSummary {
  id: string;
  providerId: string;
  status: VerificationStatus;
  submittedAt: string;
  reviewedByUserId: string | null;
  reviewerDisplayName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  rejectionReason: string | null;
  provider: {
    id: string; userId: string; ownerDisplayName: string; ownerEmail: string;
    businessName: string; profileDescription: string | null; experienceYears: number;
    verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected' | 'suspended';
  };
}
export interface VerificationSubmission extends VerificationSummary {
  businessDetailsSource: 'submission_snapshot' | 'current_legacy';
  snapshotCapturedAt: string | null;
  businessDetails: null | {
    entityType: string; commercialStatus: string; legalName: string;
    tradeName: string | null; registeredBrandName: string | null; taxOffice: string | null;
    taxNumber: string | null; mersisNumber: string | null; kepAddress: string | null;
    registeredLocationId: string | null; createdAt: string; updatedAt: string;
  };
  credentials: SubmissionCredential[];
}
export type VerificationDecision = { decision: 'approve'; reviewNote?: string } | { decision: 'reject'; rejectionReason: string; reviewNote?: string };
export interface VerificationFilters { page: number; limit: number; status?: VerificationStatus; providerId?: string }
export const adminVerificationsApi = {
  list: ({ page, limit, status, providerId }: VerificationFilters, signal?: AbortSignal, force = false) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    if (providerId) query.set('providerId', providerId);
    return cachedApiRead<{ submissions: VerificationSummary[]; pagination: Pagination }>(`/admin/provider-verifications?${query}`, signal, force);
  },
  selectForProvider: async (providerId: string, signal?: AbortSignal, force = false) => {
    const result = await adminVerificationsApi.list({ providerId, status: 'pending', page: 1, limit: 1 }, signal, force);
    if (result.pagination.total > 1 || result.submissions.length > 1) throw new Error('Ambiguous pending application');
    const selected = result.submissions[0];
    if (selected && (selected.providerId !== providerId || selected.status !== 'pending')) throw new Error('Invalid application selection');
    return { submissionId: selected?.id || null };
  },
  detail: (id: string, signal?: AbortSignal, force = false) => cachedApiRead<{ submission: VerificationSubmission }>(`/admin/provider-verifications/${encodeURIComponent(id)}`, signal, force),
  // The shared client invalidates reads even on an uncertain mutation outcome.
  // It only replays after its existing authenticated 401 refresh, never on 5xx/network errors.
  decide: (id: string, body: VerificationDecision) => apiRequest<{ submission: VerificationSubmission }>(`/admin/provider-verifications/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) }),
};

export function verificationDecision(decision: 'approve' | 'reject', reason: string, note: string): VerificationDecision | null {
  const rejectionReason = reason.trim(), reviewNote = note.trim();
  if (reviewNote.length > 2000 || (decision === 'reject' && (!rejectionReason || rejectionReason.length > 2000))) return null;
  return decision === 'approve'
    ? { decision, ...(reviewNote ? { reviewNote } : {}) }
    : { decision, rejectionReason, ...(reviewNote ? { reviewNote } : {}) };
}
