import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { SearchPage } from './SearchPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn(() => ({ user: null })) }));

vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn().mockResolvedValue({ categories: [] }) } }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
  vi.mocked(categoriesApi.list).mockClear();
});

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

it('translates the empty search message again after a language switch', async () => {
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  const input = screen.getByLabelText('What can we help with?');
  fireEvent.change(input, { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a service or describe what you need.');

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByRole('alert')).toHaveTextContent('Bir hizmet girin veya neye ihtiyacınız olduğunu anlatın.');
  expect(input).toHaveValue('   ');
});

it('keeps the original search design without customer onboarding prompts', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-original', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Find the right service for the job.' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.queryByText('NEW HERE?')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Dismiss|Find services/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText('What can we help with?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  expect(categoriesApi.list).toHaveBeenCalledTimes(1);
});
