import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { LandingPage } from './LandingPage';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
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
