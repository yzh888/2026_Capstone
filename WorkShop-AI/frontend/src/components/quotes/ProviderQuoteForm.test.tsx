import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceRequestsApi } from '../../api/serviceRequests';
import i18n from '../../i18n';
import type { ServiceRequest } from '../../types/api';
import { ProviderQuoteForm } from './ProviderQuoteForm';

vi.mock('../../api/serviceRequests', () => ({ serviceRequestsApi: { createQuote: vi.fn() } }));

const request = { id: 'request-1', currency: 'TRY' } as ServiceRequest;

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
});
