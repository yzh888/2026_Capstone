import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import { ProviderServiceFormPage } from './ProviderServiceFormPage';

vi.mock('../api/provider', () => ({ providerApi: {
  listCategories: vi.fn(async () => ({
    categories: [{ id: 'category-1', parentId: null, name: 'Plumbing', slug: 'plumbing', isActive: true }],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
  })),
  generateServiceDescription: vi.fn(async () => ({
    draft: {
      description: 'We provide practical blocked drain repair using the plumbing skills listed by the provider. Customers can review the service details and request a quote for the exact work required.',
      language: 'en',
      modelVersion: 'test-model',
      promptVersion: 'service-description-v1',
    },
  })),
  createService: vi.fn(),
  updateService: vi.fn(),
  getService: vi.fn(),
} }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('generates an editable description draft from the service form', async () => {
  render(<MemoryRouter initialEntries={['/provider/services/new']}><Routes>
    <Route path="/provider/services/new" element={<ProviderServiceFormPage />} />
  </Routes></MemoryRouter>);

  await userEvent.selectOptions(await screen.findByLabelText('Category'), 'category-1');
  await userEvent.type(screen.getByLabelText('Service name'), 'Blocked drain repair');
  await userEvent.type(screen.getByLabelText(/Skills/), 'drain repair, plumbing');
  await userEvent.click(screen.getByRole('button', { name: 'Generate with AI' }));

  await waitFor(() => expect(providerApi.generateServiceDescription).toHaveBeenCalledWith({
    categoryName: 'Plumbing',
    title: 'Blocked drain repair',
    skills: ['drain repair', 'plumbing'],
    serviceDetails: undefined,
    tone: 'professional',
    language: 'en',
  }));
  expect((screen.getByLabelText(/Description/) as HTMLTextAreaElement).value)
    .toContain('blocked drain repair');
  expect(providerApi.createService).not.toHaveBeenCalled();
});
