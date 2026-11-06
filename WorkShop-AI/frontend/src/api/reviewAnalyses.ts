import { apiRequest } from './client';
import type { Pagination, Review } from '../types/api';

export type Sentiment = 'positive' | 'negative' | 'neutral' | 'mixed';
export type ReviewAnalysis = { reviewId: string; status: 'not_queued' } | {
  reviewId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'skipped';
  sentiment: Sentiment | null;
  sentimentScore: number | null;
  complaints: string[];
  strengths: string[];
  fakeRiskScore: number | null;
  isSuspicious: boolean | null;
  suspiciousReasons: string[];
  modelVersion: string | null;
  riskThreshold: number | null;
  riskPolicyVersion: string | null;
  analyzedAt: string | null;
  lastErrorCode: string | null;
};
export interface AnalysisSummary {
  totalReviewCount: number;
  completedCount: number;
  pendingCount: number;
  processingCount: number;
  failedCount: number;
  skippedCount: number;
  notQueuedCount: number;
  analysisCoverage: number | null;
  sentimentCounts: Record<Sentiment, number>;
  suspiciousCount: number;
  suspiciousRatio: number | null;
  averageFakeRiskScore: number | null;
}
// Task states can change during inspection; bypass the shared GET cache.
const read = <T>(path: string, signal?: AbortSignal) => apiRequest<T>(path, { signal: signal ?? new AbortController().signal, cache: 'no-store' });
export const reviewAnalysesApi = {
  summary: (id: string, signal?: AbortSignal) => read<{ summary: AnalysisSummary }>(`/review-analyses/providers/${encodeURIComponent(id)}/summary`, signal),
  analysis: (id: string, signal?: AbortSignal) => read<{ analysis: ReviewAnalysis }>(`/review-analyses/reviews/${encodeURIComponent(id)}`, signal),
  reviews: (id: string, page: number, signal?: AbortSignal) => read<{ reviews: Review[]; pagination: Pagination }>(`/providers/${encodeURIComponent(id)}/reviews?page=${page}&limit=10`, signal),
};
