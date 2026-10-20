import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import i18n from '../../i18n';
import { ratingsApi } from '../../api/ratings';
import { dimensions, emptyRatings, statusLabel, validRatings } from '../../types/ratings';
import { BookingReviewForm, ProviderRatings, TrustScoreCard } from './Ratings';
vi.mock('../../api/ratings', () => ({ ratingsApi: { booking: vi.fn(), create: vi.fn(), summary: vi.fn(), trust: vi.fn() } }));
const ratings = { overallRating: 5, serviceQualityRating: 4, communicationRating: 3, priceSatisfactionRating: 2, punctualityRating: 1 };
const review = { ...ratings, id: 'review', reviewText: 'Excellent service' };
const summary = { providerId: 'p', reviewCount: 3, averages: { overall: 4.33, serviceQuality: 4, communication: 3, priceSatisfaction: 2, punctuality: 1 }, distribution: { 5: 2, 4: 0, 3: 1, 2: 0, 1: 0 } };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(ratingsApi.booking).mockRejectedValue(new ApiError('No review', 404, 'REVIEW_NOT_FOUND', undefined));
  vi.mocked(ratingsApi.create).mockResolvedValue({ review });
  vi.mocked(ratingsApi.summary).mockResolvedValue({ ratingSummary: summary });
  vi.mocked(ratingsApi.trust).mockResolvedValue({ trustScore: { providerId: 'p', score: 72, status: 'provisional', version: 'v1' } });
});
afterEach(cleanup);
async function selectRatings() {
  await screen.findByRole('button', { name: 'Submit review' });
  for (const [key, label] of dimensions) fireEvent.click(within(screen.getByRole('group', { name: i18n.t(label) })).getByRole('radio', { name: `${ratings[key]} of 5` }));
}
it('validates all five integer scores and unknown status without inventing verification', () => {
  expect(validRatings(emptyRatings)).toBe(false);
  expect(validRatings(ratings)).toBe(true);
  expect(validRatings({ ...ratings, overallRating: 1.5 })).toBe(false);
  expect(validRatings({ ...ratings, overallRating: 6 })).toBe(false);
  expect(statusLabel('new-status')).toBe('Unavailable');
});
it('submits the exact five-dimension contract once and refreshes statistics on success', async () => {
  let resolve!: (value: { review: typeof review }) => void;
  vi.mocked(ratingsApi.create).mockReturnValue(new Promise(r => { resolve = r; }));
  render(<BookingReviewForm bookingId="b" providerId="p" verificationStatus="verified" />);
  await selectRatings();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '  Excellent service  ' } });
  const button = screen.getByRole('button', { name: 'Submit review' });
  fireEvent.click(button); fireEvent.click(button);
  expect(ratingsApi.create).toHaveBeenCalledTimes(1);
  expect(ratingsApi.create).toHaveBeenCalledWith('b', { ...ratings, reviewText: 'Excellent service' });
  await act(async () => resolve({ review }));
  expect(await screen.findByText('Review submitted successfully.')).toBeInTheDocument();
  await waitFor(() => expect(ratingsApi.summary).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Submit review' })).not.toBeInTheDocument();
});
it('does not submit incomplete scores', async () => {
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  await screen.findByRole('button', { name: 'Submit review' });
  fireEvent.submit(screen.getByRole('button', { name: 'Submit review' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('every dimension');
  expect(ratingsApi.create).not.toHaveBeenCalled();
});
it('shows an existing review without a submission action', async () => {
  vi.mocked(ratingsApi.booking).mockResolvedValue({ review });
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  expect(await screen.findByText('This booking has already been reviewed.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Submit review' })).not.toBeInTheDocument();
});
it('reconciles a concurrent duplicate review', async () => {
  vi.mocked(ratingsApi.create).mockRejectedValue(new ApiError('Already reviewed', 409, 'REVIEW_EXISTS', undefined));
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  await selectRatings();
  vi.mocked(ratingsApi.booking).mockResolvedValue({ review });
  fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
  expect(await screen.findByText('This booking has already been reviewed.')).toBeInTheDocument();
  expect(ratingsApi.create).toHaveBeenCalledTimes(1);
});
it('retains input after a failed submission and checks the server before retry', async () => {
  vi.mocked(ratingsApi.create).mockRejectedValue(new Error('Connection interrupted'));
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  await selectRatings();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep my review' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
  expect(await screen.findByText('Connection interrupted')).toBeInTheDocument();
  await waitFor(() => expect(ratingsApi.booking).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('textbox')).toHaveValue('Keep my review');
});
it('blocks the form when eligibility cannot be checked', async () => {
  vi.mocked(ratingsApi.booking).mockRejectedValue(new ApiError('Forbidden', 403, 'FORBIDDEN', undefined));
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  expect(await screen.findByRole('button', { name: 'Retry review check' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Submit review' })).not.toBeInTheDocument();
});
it('renders real summary averages, counts, distribution and public trust fields', async () => {
  render(<ProviderRatings providerId="p" verificationStatus="verified" />);
  expect(await screen.findByText('Overall Rating: 4.33 / 5')).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: '5 star reviews' })).toHaveAttribute('value', '2');
  expect(await screen.findByText('72')).toBeInTheDocument();
  expect(screen.getByText('Data sufficiency: Provisional')).toBeInTheDocument();
  expect(screen.getByText('Review Count: 3')).toBeInTheDocument();
  expect(screen.getByText('Verified')).toBeInTheDocument();
});
it('renders no-review and null-average states', async () => {
  vi.mocked(ratingsApi.summary).mockResolvedValue({ ratingSummary: { ...summary, reviewCount: 0, averages: { overall: null, serviceQuality: null, communication: null, priceSatisfaction: null, punctuality: null }, distribution: {} } });
  render(<ProviderRatings providerId="p" />);
  expect(await screen.findByText('No reviews yet.')).toBeInTheDocument();
  expect(screen.getByText('Overall Rating: — / 5')).toBeInTheDocument();
});
it('isolates a trust API error from available summary and verification data and supports retry', async () => {
  vi.mocked(ratingsApi.trust).mockRejectedValueOnce(new Error('Trust temporarily unavailable'));
  render(<TrustScoreCard providerId="p" verificationStatus="pending" />);
  expect(await screen.findByText('Trust temporarily unavailable')).toBeInTheDocument();
  expect(await screen.findByText('Review Count: 3')).toBeInTheDocument();
  expect(screen.getByText('Pending')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry Trust Score' }));
  expect(await screen.findByText('Data sufficiency: Provisional')).toBeInTheDocument();
});

it('keeps review entry blocked after the server rejects completion eligibility', async () => {
  vi.mocked(ratingsApi.create).mockRejectedValue(new ApiError('Only completed bookings may be reviewed.', 409, 'BOOKING_NOT_COMPLETED', undefined));
  render(<BookingReviewForm bookingId="b" providerId="p" />);
  await selectRatings();
  fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
  expect(await screen.findByText('Only completed bookings may be reviewed.')).toBeInTheDocument();
  await waitFor(() => expect(ratingsApi.booking).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: 'Submit review' })).not.toBeInTheDocument();
});
it('shows loading and independently retries a failed summary without hiding Trust Score', async () => {
  vi.mocked(ratingsApi.summary).mockRejectedValue(new Error('Ratings unavailable'));
  render(<ProviderRatings providerId="p" />);
  expect(screen.getByText('Loading ratings…')).toBeInTheDocument();
  expect(await screen.findByText('Ratings unavailable')).toBeInTheDocument();
  expect(await screen.findByText('Data sufficiency: Provisional')).toBeInTheDocument();
  vi.mocked(ratingsApi.summary).mockResolvedValue({ ratingSummary: summary });
  fireEvent.click(screen.getByRole('button', { name: 'Retry ratings' }));
  expect(await screen.findByText('Overall Rating: 4.33 / 5')).toBeInTheDocument();
});
it('shows unavailable status instead of guessing verification or data sufficiency', async () => {
  vi.mocked(ratingsApi.trust).mockResolvedValue({ trustScore: { providerId: 'p', score: 15, status: 'future-status', version: 'v1' } });
  render(<TrustScoreCard providerId="p" />);
  expect(await screen.findByText('Data sufficiency: Unavailable')).toBeInTheDocument();
  expect(screen.getByText('Unavailable')).toBeInTheDocument();
});

describe('Turkish ratings', () => {
  afterEach(async () => { await i18n.changeLanguage('en'); });

  it('shows dimensions, averages, review counts and Trust Score labels in Turkish', async () => {
    await i18n.changeLanguage('tr');
    render(<ProviderRatings providerId="p" verificationStatus="verified" />);
    expect(await screen.findByText('Genel puan: 4,33 / 5')).toBeInTheDocument();
    expect(screen.getByText('3 değerlendirme')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '5 yıldızlı değerlendirmeler' })).toHaveAttribute('value', '2');
    expect(await screen.findByText('Veri yeterliliği: Geçici')).toBeInTheDocument();
    expect(screen.getByText('Değerlendirme sayısı: 3')).toBeInTheDocument();
    expect(screen.getByText('Puan: 4,33 / 5')).toBeInTheDocument();
    expect(screen.getByText('Doğrulandı')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Güven Puanı' })).toBeInTheDocument();
  });

  it('switches review form text and validation messages without checking the booking again', async () => {
    render(<BookingReviewForm bookingId="b" providerId="p" />);
    await screen.findByRole('button', { name: 'Submit review' });
    fireEvent.submit(screen.getByRole('button', { name: 'Submit review' }).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('every dimension');
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByRole('alert')).toHaveTextContent('Her ölçüt için 1 ile 5 arasında bir puan seçin.');
    expect(screen.getByRole('group', { name: 'Dakiklik' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Değerlendirmeyi gönder' })).toBeInTheDocument();
    expect(ratingsApi.booking).toHaveBeenCalledTimes(1);
    expect(ratingsApi.create).not.toHaveBeenCalled();
  });

  it('uses Turkish status labels for unknown statuses', async () => {
    await i18n.changeLanguage('tr');
    expect(statusLabel('new-status')).toBe('Kullanılamıyor');
    expect(statusLabel('insufficient_data')).toBe('Yetersiz veri');
  });
});
