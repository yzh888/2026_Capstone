import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import i18n from '../i18n';
import { ProviderServiceFormPage } from './ProviderServiceFormPage';

vi.mock('../api/provider', () => ({
  providerApi: { listCategories: vi.fn(), getService: vi.fn(), createService: vi.fn(), updateService: vi.fn(), generateServiceDescription: vi.fn() },
}));

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(providerApi.listCategories).mockResolvedValue({ categories: [] } as never);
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
