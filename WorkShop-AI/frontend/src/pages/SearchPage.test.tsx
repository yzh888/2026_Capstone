import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { SearchPage } from './SearchPage';

vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn().mockResolvedValue({ categories: [] }) } }));

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('shows the search home in English by default', () => {
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Find the right service for the job.' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Cleaning/ })).toBeInTheDocument();
});

it('shows the search home in Turkish', async () => {
  await i18n.changeLanguage('tr');
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'İşiniz için doğru hizmeti bulun.' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Temizlik/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ara' })).toBeInTheDocument();
});
