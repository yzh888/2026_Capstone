import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import i18n from '../i18n';
import type { AdminProviderDetail, Category, Service } from '../types/api';
import { AdminServiceDetailPage, AdminServicesPage } from './AdminPages';

vi.mock('../api/provider', () => ({ providerApi: {
  getAdminProfile: vi.fn(), getService: vi.fn(), listCategories: vi.fn(), updateService: vi.fn(), listAdminServices: vi.fn(), listAdminProfiles: vi.fn(), deactivateService: vi.fn(),
} }));

const categories: Category[] = [
  { id: 'category-1', parentId: null, name: 'Cleaning', slug: 'cleaning', isActive: true },
  { id: 'category-2', parentId: null, name: 'Garden Care', slug: 'garden-care', isActive: true },
] as Category[];
const service: Service = {
  id: 'service-1', providerId: 'provider-1', categoryId: 'category-1', title: 'Deep clean', description: 'Whole flat cleaning.',
  priceMinor: 12500, currency: 'TRY', skills: ['cleaning'], status: 'active',
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};
const page = { page: 1, limit: 100, total: 2, totalPages: 1 };

beforeEach(() => {
  vi.mocked(providerApi.listCategories).mockResolvedValue({ categories, pagination: page });
  vi.mocked(providerApi.getService).mockResolvedValue({ service });
  vi.mocked(providerApi.getAdminProfile).mockResolvedValue({ provider: { id: 'provider-1', businessName: 'Clean Co' } as AdminProviderDetail });
  vi.mocked(providerApi.listAdminServices).mockResolvedValue({ services: [service, { ...service, id: 'service-2', categoryId: 'category-2', title: 'Hedge trim' }], pagination: page } as never);
});

afterEach(async () => {
  cleanup();
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
});

it('translates seeded category labels in the service list and keeps custom names', async () => {
  render(<MemoryRouter initialEntries={['/admin/services']}><AdminServicesPage /></MemoryRouter>);
  const table = await screen.findByRole('table');
  expect(within(table).getByText('Cleaning')).toBeInTheDocument();
  expect(within(table).getByText('Garden Care')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(within(table).getByText('Temizlik')).toBeInTheDocument();
  expect(within(table).getByText('Garden Care')).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Temizlik' })).toHaveValue('category-1');
  expect(providerApi.listAdminServices).toHaveBeenCalledTimes(1);
});

it('translates the category in the detail view and selector but still saves its id', async () => {
  vi.mocked(providerApi.updateService).mockImplementation(async (_id, payload) => ({ service: { ...service, ...payload } as Service }));
  render(<MemoryRouter initialEntries={['/admin/services/service-1']}><Routes><Route path="/admin/services/:serviceId" element={<AdminServiceDetailPage />} /></Routes></MemoryRouter>);
  expect((await screen.findAllByText('Cleaning')).length).toBeGreaterThan(0);

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getAllByText('Temizlik').length).toBeGreaterThan(0);
  expect(screen.queryByText('Cleaning')).not.toBeInTheDocument();
  const selector = screen.getByRole('option', { name: 'Garden Care' }).closest('select')!;
  expect(selector).toHaveValue('category-1');
  await userEvent.selectOptions(selector, 'category-2');
  await userEvent.click(screen.getByRole('button', { name: i18n.t('admin.serviceDetail.save') }));
  expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({ categoryId: 'category-2' }));
  expect(providerApi.getService).toHaveBeenCalledTimes(1);
});
