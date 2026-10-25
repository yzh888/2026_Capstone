import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { LandingPage } from './LandingPage';

afterEach(async () => {
  cleanup();
  vi.unstubAllEnvs();
  localStorage.clear();
  await i18n.changeLanguage('en');
});
it('preserves signup destinations and reports the provider CTA without collecting page content', async () => {
  vi.stubEnv('VITE_ANALYTICS_ENABLED', 'true');
  const listener = vi.fn();
  window.addEventListener('workshop:marketing', listener);
  render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole('link', { name: 'Help Center' })).toHaveLength(2);
  const cta = screen.getByRole('link', { name: 'Become a provider →' });
  expect(cta).toHaveAttribute('href', '/register');
  await userEvent.click(cta);
  expect(listener.mock.calls[0][0].detail).toEqual({
    event: 'landing_cta',
    source: 'provider',
  });
  window.removeEventListener('workshop:marketing', listener);
});
it('shows English by default', () => {
  render(<MemoryRouter><LandingPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Find the right local professional for the job.' })).toBeInTheDocument();
  expect(screen.getByText('Air-conditioner Maintenance')).toBeInTheDocument();
});

it('switches to Turkish from the public header and remembers the choice', async () => {
  render(<MemoryRouter><LandingPage /></MemoryRouter>);
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');

  expect(screen.getByRole('heading', { name: 'İşiniz için doğru yerel uzmanı bulun.' })).toBeInTheDocument();
  expect(screen.getByText('Klima Bakımı')).toBeInTheDocument();
  expect(document.documentElement.lang).toBe('tr');
  expect(localStorage.getItem('workshop-ai.language')).toBe('tr');
});
