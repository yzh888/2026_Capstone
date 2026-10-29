import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import i18n from '../i18n';
import { regionCurrency } from '../utils/currencies';
import { ProviderServiceFormPage } from './ProviderServiceFormPage';

vi.mock('../api/provider', () => ({
  providerApi: { listCategories: vi.fn(), getService: vi.fn(), getServicePricing: vi.fn(), createService: vi.fn(), updateService: vi.fn(), generateServiceDescription: vi.fn() },
}));

// The default currency follows the device region; tests pin it so they do not depend on the machine.
vi.mock('../utils/currencies', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/currencies')>()),
  regionCurrency: vi.fn(() => 'TRY'),
}));

const category = { id: 'category-1', name: 'Plumbing', slug: 'plumbing' };

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(regionCurrency).mockReturnValue('TRY');
  vi.mocked(providerApi.listCategories).mockResolvedValue({ categories: [] } as never);
  vi.mocked(providerApi.getServicePricing).mockResolvedValue({ pricing: { details: null } });
});

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('ProviderServiceFormPage validation', () => {
  it('shows Turkish field messages instead of submitting and follows a language switch', async () => {
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);
    const title = screen.getByLabelText('Hizmet adı');
    await userEvent.type(title, 'A');
    await userEvent.click(screen.getByRole('button', { name: 'Hizmeti kaydet' }));

    expect(providerApi.createService).not.toHaveBeenCalled();
    const category = screen.getByLabelText('Kategori');
    expect(category).toHaveFocus();
    expect(category).toHaveAccessibleDescription('Geçerli bir kategori seçin.');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title).toHaveAccessibleDescription('Başlık 2–160 karakter olmalıdır.');
    expect(screen.getByLabelText('Açıklama')).toHaveAccessibleDescription('Açıklama 1–5000 karakter olmalıdır.');
    expect(screen.getByLabelText(/^Fiyat \(TRY\)/)).toHaveAccessibleDescription('Geçerli ve negatif olmayan bir fiyat girin.');

    await act(() => i18n.changeLanguage('en'));

    expect(screen.getByLabelText('Service name')).toHaveValue('A');
    expect(screen.getByLabelText('Service name')).toHaveAccessibleDescription('Title must contain 2–160 characters.');
    expect(screen.getByLabelText(/^Price/)).toHaveAccessibleDescription('Enter a valid non-negative price.');
  });

  it('rejects a price with more than two decimals', async () => {
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/^Fiyat \(TRY\)/), '10.005');
    await userEvent.click(screen.getByRole('button', { name: 'Hizmeti kaydet' }));
    expect(screen.getByLabelText(/^Fiyat \(TRY\)/)).toHaveAttribute('aria-invalid', 'true');
    expect(providerApi.createService).not.toHaveBeenCalled();
  });

  it('previews an AI description and only writes it after provider confirmation', async () => {
    vi.mocked(providerApi.listCategories).mockResolvedValue({
      categories: [{ id: 'category-1', name: 'Plumbing', slug: 'plumbing' }],
    } as never);
    vi.mocked(providerApi.generateServiceDescription).mockResolvedValue({
      draft: { description: 'Professional blocked drain repair.', language: 'en', modelVersion: 'test', promptVersion: 'v1' },
    });
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);

    await userEvent.selectOptions(await screen.findByLabelText('Kategori'), 'category-1');
    await userEvent.type(screen.getByLabelText('Hizmet adı'), 'Blocked drain repair');
    await userEvent.click(screen.getByRole('button', { name: 'Yapay zekâ ile açıklama oluştur' }));

    expect(await screen.findByRole('heading', { name: 'Yapay zekâ açıklama taslağı' })).toBeInTheDocument();
    expect(screen.getByText('Professional blocked drain repair.')).toBeInTheDocument();
    expect(screen.getByLabelText('Açıklama')).toHaveValue('');
    expect(providerApi.generateServiceDescription).toHaveBeenCalledWith(expect.objectContaining({
      categoryName: 'Plumbing', title: 'Blocked drain repair', language: 'tr',
    }));
    expect(providerApi.createService).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Bu açıklamayı kullan' }));
    expect(screen.getByLabelText('Açıklama')).toHaveValue('Professional blocked drain repair.');
    expect(screen.queryByRole('heading', { name: 'Yapay zekâ açıklama taslağı' })).not.toBeInTheDocument();
  });
});

describe('ProviderServiceFormPage currency', () => {
  async function fillRequiredFields() {
    await userEvent.selectOptions(await screen.findByLabelText('Category'), 'category-1');
    await userEvent.type(screen.getByLabelText('Service name'), 'Leaking pipe repair');
    await userEvent.type(screen.getByLabelText('Description'), 'Fixes leaking pipes.');
  }

  beforeEach(async () => {
    await i18n.changeLanguage('en');
    vi.mocked(providerApi.listCategories).mockResolvedValue({ categories: [category] } as never);
    vi.mocked(providerApi.createService).mockResolvedValue({ service: {} } as never);
    vi.mocked(providerApi.updateService).mockResolvedValue({ service: {} } as never);
  });

  it('defaults a new service to the currency of the user region', () => {
    vi.mocked(regionCurrency).mockReturnValue('AUD');
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);

    expect(screen.getByLabelText('Currency')).toHaveValue('AUD');
    expect(screen.getByLabelText(/^Price \(AUD\)/)).toBeInTheDocument();
  });

  it('sends the typed price in minor units of the selected currency', async () => {
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/^Price \(TRY\)/), '1800.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }));

    expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({
      priceMinor: 180050,
      currency: 'TRY',
      pricing: {
        priceKind: 'fixed', unit: 'job',
        inclusions: { labor: true, materials: false, tax: true, travel: true },
      },
    }));
  });

  it('keeps price details optional and submits a changed choice only when the provider edits it', async () => {
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/^Price \(TRY\)/), '100');

    const summary = screen.getByText('Price details (optional)');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    await userEvent.click(summary);
    await userEvent.selectOptions(screen.getByLabelText('How is this price charged?'), 'rate-hour');
    await userEvent.click(screen.getByLabelText('Materials'));
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }));

    expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({
      pricing: {
        priceKind: 'rate', unit: 'hour',
        inclusions: { labor: true, materials: true, tax: true, travel: true },
      },
    }));
  });

  it('uses whole units for a zero-decimal currency', async () => {
    render(<MemoryRouter><ProviderServiceFormPage /></MemoryRouter>);
    await fillRequiredFields();
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'JPY');
    const price = screen.getByLabelText(/^Price \(JPY\)/);

    await userEvent.type(price, '10.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }));
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(providerApi.createService).not.toHaveBeenCalled();

    await userEvent.clear(price);
    await userEvent.type(price, '1500');
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }));
    expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({ priceMinor: 1500, currency: 'JPY' }));
  });

  it('keeps the currency of an existing service when editing it', async () => {
    vi.mocked(providerApi.getService).mockResolvedValue({
      service: {
        categoryId: 'category-1', title: 'Leaking pipe repair', description: 'Fixes leaking pipes.',
        priceMinor: 12345, currency: 'AUD', skills: [], status: 'active',
      },
    } as never);
    vi.mocked(providerApi.getServicePricing).mockResolvedValue({ pricing: { details: {
      basis: { price_kind: 'rate', unit: 'hour', quantity: '1' },
      scope: { inclusions: { labor: 'included', materials: 'included', tax: 'excluded', travel: 'excluded' } },
    } } });
    render(
      <MemoryRouter initialEntries={['/provider/services/service-1/edit']}>
        <Routes><Route path="/provider/services/:id/edit" element={<ProviderServiceFormPage />} /></Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByDisplayValue('123.45')).toBeInTheDocument();
    expect(screen.getByLabelText('Currency')).toHaveValue('AUD');
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }));

    expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({
      priceMinor: 12345, currency: 'AUD',
      pricing: {
        priceKind: 'rate', unit: 'hour',
        inclusions: { labor: true, materials: true, tax: false, travel: false },
      },
    }));
  });
});
