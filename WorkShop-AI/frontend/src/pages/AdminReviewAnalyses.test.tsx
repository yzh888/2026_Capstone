import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reviewAnalysesApi, type AnalysisSummary, type ReviewAnalysis } from '../api/reviewAnalyses';
import { ApiError } from '../api/client';
import i18n from '../i18n';
import { AdminReviewAnalyses } from './AdminReviewAnalyses';

vi.mock('../api/reviewAnalyses', () => ({ reviewAnalysesApi: {
  summary: vi.fn(), reviews: vi.fn(), analysis: vi.fn(),
} }));

const providerId = '22222222-2222-4222-8222-222222222222';
const reviewId = '33333333-3333-4333-8333-333333333333';
const summary: AnalysisSummary = {
  totalReviewCount: 1000, completedCount: 1, pendingCount: 0, processingCount: 0,
  failedCount: 0, skippedCount: 0, notQueuedCount: 999, suspiciousCount: 1,
  analysisCoverage: 0.001, suspiciousRatio: 1, averageFakeRiskScore: 0.65,
  sentimentCounts: { positive: 1, negative: 0, neutral: 0, mixed: 0 },
};
const analysis: Exclude<ReviewAnalysis, { status: 'not_queued' }> = {
  reviewId, status: 'completed', sentiment: 'positive', sentimentScore: 0.95,
  strengths: ['punctuality', 'communication', 'service quality', 'professionalism', 'cleanliness', 'reliability'],
  complaints: ['price'], fakeRiskScore: 0.65, isSuspicious: true,
  suspiciousReasons: ['Reviewer has no earlier reviews in the available history.'],
  modelVersion: 'review-model-v1', riskThreshold: 0.5, riskPolicyVersion: 'policy-v1',
  analyzedAt: '2026-10-31T10:00:00Z', lastErrorCode: null,
};

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
  vi.mocked(reviewAnalysesApi.summary).mockResolvedValue({ summary });
  vi.mocked(reviewAnalysesApi.reviews).mockResolvedValue({
    reviews: [{ id: reviewId, providerId, overallRating: 4.5, reviewText: 'Original customer review.' }],
    pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
  });
  vi.mocked(reviewAnalysesApi.analysis).mockResolvedValue({ analysis });
});

afterEach(cleanup);

async function inspect() {
  render(<AdminReviewAnalyses providerId={providerId} />);
  await userEvent.click(await screen.findByRole('button', { name: 'View AI analysis' }));
  await screen.findByText('review-model-v1');
}

describe('admin review analysis localisation', () => {
  it('translates fixed labels and formats numbers without fetching again on a language switch', async () => {
    await inspect();
    expect(screen.getByText('Punctuality')).toBeInTheDocument();
    expect(screen.getByText('Reviewer has no earlier reviews in the available history.')).toBeInTheDocument();
    expect(screen.getByText('Total reviews').parentElement).toHaveTextContent('1,000');
    expect(screen.getByText('Rating: 4.5 / 5')).toBeInTheDocument();

    await act(async () => { await i18n.changeLanguage('tr'); });

    for (const label of ['Dakiklik', 'İletişim', 'Hizmet kalitesi', 'Fiyat', 'Profesyonellik', 'Temizlik', 'Güvenilirlik']) {
      expect(screen.getByText(label, { exact: true })).toBeInTheDocument();
    }
    expect(screen.getByText('Mevcut geçmişte bu kullanıcının önceki değerlendirmesi yok.')).toBeInTheDocument();
    expect(screen.getByText('Risk eşiği (0–1)').parentElement).toHaveTextContent('0,5');
    expect(screen.getByText('Toplam değerlendirme').parentElement).toHaveTextContent('1.000');
    expect(screen.getByText('Puan: 4,5 / 5')).toBeInTheDocument();
    expect(screen.getByText('Original customer review.')).toBeInTheDocument();
    expect(screen.getByText('review-model-v1')).toBeInTheDocument();
    expect(reviewAnalysesApi.summary).toHaveBeenCalledTimes(1);
    expect(reviewAnalysesApi.reviews).toHaveBeenCalledTimes(1);
    expect(reviewAnalysesApi.analysis).toHaveBeenCalledTimes(1);
  });

  it('preserves unknown analysis labels and free-text reasons', async () => {
    vi.mocked(reviewAnalysesApi.analysis).mockResolvedValue({ analysis: {
      ...analysis, strengths: ['new aspect'], suspiciousReasons: ['A custom explanation from the analysis service.'],
    } });
    await inspect();
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByText('new aspect')).toBeInTheDocument();
    expect(screen.getByText('A custom explanation from the analysis service.')).toBeInTheDocument();
    expect(reviewAnalysesApi.analysis).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['pending', 'Analiz çalışmayı bekliyor. Durumu kontrol etmek için yenileyin.'],
    ['processing', 'Analiz sürüyor. Durumu kontrol etmek için yenileyin.'],
    ['failed', 'Analiz başarısız oldu. Tamamlanmış sonuç yok.'],
    ['skipped', 'Bu değerlendirmede analiz edilecek metin yok.'],
  ] as const)('updates the %s explanation without repeating the analysis request', async (status, explanation) => {
    vi.mocked(reviewAnalysesApi.analysis).mockResolvedValue({ analysis: { ...analysis, status } });
    render(<AdminReviewAnalyses providerId={providerId} />);
    await userEvent.click(await screen.findByRole('button', { name: 'View AI analysis' }));
    await screen.findByText(i18n.t(`admin.aiReviews.explanation.${status}`));
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByText(explanation)).toBeInTheDocument();
    expect(screen.queryByText('review-model-v1')).not.toBeInTheDocument();
    expect(reviewAnalysesApi.analysis).toHaveBeenCalledTimes(1);
  });

  it('translates the not-queued state without inventing analysis results', async () => {
    vi.mocked(reviewAnalysesApi.analysis).mockResolvedValue({ analysis: { reviewId, status: 'not_queued' } });
    render(<AdminReviewAnalyses providerId={providerId} />);
    await userEvent.click(await screen.findByRole('button', { name: 'View AI analysis' }));
    await screen.findByText('This review has no analysis task. No result is available.');
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByText('Bu değerlendirme için analiz görevi ve sonuç yok.')).toBeInTheDocument();
    expect(screen.queryByText('review-model-v1')).not.toBeInTheDocument();
    expect(reviewAnalysesApi.analysis).toHaveBeenCalledTimes(1);
  });

  it('retranslates a disabled-service error without retrying the request', async () => {
    vi.mocked(reviewAnalysesApi.summary).mockRejectedValue(new ApiError('Server analysis disabled.', 503, 'REVIEW_ANALYSIS_DISABLED', undefined));
    render(<AdminReviewAnalyses providerId={providerId} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('AI review analysis is not enabled on the server.');
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByRole('alert')).toHaveTextContent('Sunucuda değerlendirme analizi etkin değil.');
    expect(reviewAnalysesApi.summary).toHaveBeenCalledTimes(1);
  });
});
