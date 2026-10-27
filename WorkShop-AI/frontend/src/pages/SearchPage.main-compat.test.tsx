import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { SearchPage } from './SearchPage';

vi.mock('../auth/AuthContext',()=>({useAuth:()=>({user:{id:'11111111-1111-4111-8111-111111111111',roles:['customer']}})}));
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
