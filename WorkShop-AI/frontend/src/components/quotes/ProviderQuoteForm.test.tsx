import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceRequestsApi } from '../../api/serviceRequests';
import { ApiError } from '../../api/client';
import i18n from '../../i18n';
import type { Quote, ServiceRequest } from '../../types/api';
import { ProviderQuoteForm } from './ProviderQuoteForm';

vi.mock('../../api/serviceRequests', () => ({ serviceRequestsApi: { createQuote: vi.fn() } }));

const request = { id: 'request-1', currency: 'TRY' } as ServiceRequest;
const startsAt = '2035-01-10T15:00:37.123+11:00';
const endsAt = '2035-01-10T18:00:52.456+11:00';
const partialError = () => new ApiError('Confirm the entire window.', 409, 'QUOTE_TIME_CONFIRMATION_REQUIRED', {
  code: 'QUOTE_TIME_CONFIRMATION_REQUIRED', message: 'Confirm the entire window.', details: {
    proposedStartAt: startsAt, proposedEndAt: endsAt, availability: { timezones: ['Australia/Sydney'] },
  },
} as never);

beforeEach(async () => { await i18n.changeLanguage('tr'); });
afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('ProviderQuoteForm validation', () => {
  it('shows a Turkish price message instead of submitting and keeps the typed description after a language switch', async () => {
    render(<ProviderQuoteForm request={request} onSubmitted={vi.fn()} />);
    const description = screen.getByRole('textbox', { name: /Teklif açıklaması/ });
    await userEvent.type(description, 'Malzemeler dahil');
    await userEvent.click(screen.getByRole('button', { name: 'Teklifi Gönder' }));

    expect(serviceRequestsApi.createQuote).not.toHaveBeenCalled();
    const price = screen.getByRole('spinbutton');
    expect(price).toHaveFocus();
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(price).toHaveAccessibleDescription('Geçerli ve sıfırdan büyük bir teklif fiyatı girin.');

    await act(() => i18n.changeLanguage('en'));

    expect(screen.getByRole('spinbutton')).toHaveAccessibleDescription('Enter a valid positive quote price.');
    expect(screen.getByRole('textbox', { name: /Quote description/ })).toHaveValue('Malzemeler dahil');
  });

  it.each(['en', 'tr'])('requires an unchecked whole-window confirmation in %s and resubmits the complete server time', async language => {
    await i18n.changeLanguage(language);
    vi.mocked(serviceRequestsApi.createQuote).mockRejectedValueOnce(partialError()).mockResolvedValueOnce({ quote: { id: 'quote-1' } as Quote });
    const onSubmitted = vi.fn();
    render(<ProviderQuoteForm request={request} onSubmitted={onSubmitted} />);
    await userEvent.type(screen.getByRole('spinbutton'), '120');
    const send = screen.getByRole('button', { name: i18n.t('requests.quoteForm.send') });
    await userEvent.click(send);
    const confirm = await screen.findByRole('checkbox');
    expect(confirm).not.toBeChecked();
    expect(send).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Australia/Sydney');
    expect(screen.getByRole('alert')).toHaveTextContent('15:00:37');
    expect(screen.getByRole('alert')).toHaveTextContent('18:00:52');
    expect(serviceRequestsApi.createQuote).toHaveBeenCalledTimes(1);
    expect(vi.mocked(serviceRequestsApi.createQuote).mock.calls[0][1]).not.toHaveProperty('confirmOutsideAvailability');
    await userEvent.click(confirm);
    await userEvent.click(send);
    expect(serviceRequestsApi.createQuote).toHaveBeenLastCalledWith('request-1', expect.objectContaining({
      proposedStartAt: startsAt, proposedEndAt: endsAt, confirmOutsideAvailability: true,
    }));
    expect(onSubmitted).toHaveBeenCalledWith({ id: 'quote-1' });
  });

  it('clears the warning and authorization when the provider changes the proposed time', async () => {
    await i18n.changeLanguage('en');
    vi.mocked(serviceRequestsApi.createQuote).mockRejectedValueOnce(partialError()).mockResolvedValueOnce({ quote: { id: 'quote-1' } as Quote });
    render(<ProviderQuoteForm request={request} onSubmitted={vi.fn()} />);
    await userEvent.type(screen.getByRole('spinbutton'), '120');
    await userEvent.click(screen.getByRole('button', { name: 'Send Quote' }));
    await userEvent.click(await screen.findByRole('checkbox'));
    fireEvent.change(screen.getByLabelText('Alternative start'), { target: { value: '2035-02-10T10:00' } });
    fireEvent.change(screen.getByLabelText('Alternative end'), { target: { value: '2035-02-10T11:00' } });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirm the complete service time')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send Quote' }));
    const payload = vi.mocked(serviceRequestsApi.createQuote).mock.calls[1][1];
    expect(payload.proposedStartAt).toBe(new Date('2035-02-10T10:00').toISOString());
    expect(payload.proposedEndAt).toBe(new Date('2035-02-10T11:00').toISOString());
    expect(payload).not.toHaveProperty('confirmOutsideAvailability');
  });

  it('does not offer a confirmation for a window with no overlap', async () => {
    await i18n.changeLanguage('en');
    vi.mocked(serviceRequestsApi.createQuote).mockRejectedValueOnce(new ApiError('No availability for this window.', 409, 'PROVIDER_UNAVAILABLE', { details: { status: 'none', timezones: ['Australia/Sydney'], overlapWindows: [] } }));
    render(<ProviderQuoteForm request={request} onSubmitted={vi.fn()} />);
    await userEvent.type(screen.getByRole('spinbutton'), '120');
    await userEvent.click(screen.getByRole('button', { name: 'Send Quote' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No availability for this window.');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(vi.mocked(serviceRequestsApi.createQuote).mock.calls[0][1]).not.toHaveProperty('confirmOutsideAvailability');
  });
});
