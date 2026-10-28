import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuth } from '../../auth/AuthContext';
import { ProviderTour, providerTourKey } from './ProviderTour';
import { onboardingKey } from './useDismissed';

vi.mock('../../auth/AuthContext', () => ({ useAuth: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
let counter = 0;
function mount(path = '/provider', id = `tour-provider-${++counter}`, roles = ['provider']) {
  vi.mocked(useAuth).mockReturnValue({ user: { id, roles } } as ReturnType<typeof useAuth>);
  function Location() { const loc = useLocation(); return <p data-testid="route">{loc.pathname}{loc.hash}</p>; }
  return { id, ...render(<MemoryRouter initialEntries={[path]}><Location /><ProviderTour /></MemoryRouter>) };
}
it('visits all four existing destinations without requiring any form submission', async () => {
  const requests = vi.spyOn(globalThis, 'fetch');
  const { id } = mount();
  const user = userEvent.setup();
  expect(await screen.findByRole('dialog', { name: 'Make yourself at home' })).toBeInTheDocument();
  expect(screen.getByTestId('route')).toHaveTextContent('/provider/account#profile');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByRole('dialog', { name: 'Show what you offer' })).toBeInTheDocument();
  expect(screen.getByTestId('route')).toHaveTextContent('/provider/account#services');
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('dialog', { name: 'Make yourself at home' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByRole('dialog', { name: 'Set your usual hours' })).toBeInTheDocument();
  expect(screen.getByTestId('route')).toHaveTextContent('/provider/account#availability');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByRole('dialog', { name: 'Your workspace at a glance' })).toBeInTheDocument();
  expect(screen.getByTestId('route').textContent).toBe('/provider');
  await user.click(screen.getByRole('button', { name: 'Finish' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(localStorage.getItem(providerTourKey(id))).toBe('done');
  expect(requests).not.toHaveBeenCalled();
});
it('does not automatically reopen after skipping, but allows deliberate replay', async () => {
  const first = mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Skip tour' }));
  first.unmount();
  mount('/provider', first.id);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent(window, new Event('provider-tour:start'));
  expect(await screen.findByRole('dialog', { name: 'Make yourself at home' })).toBeInTheDocument();
});
it('resumes a saved step after reload and closes on Escape', async () => {
  const id = `resume-${++counter}`;
  localStorage.setItem(providerTourKey(id), '2');
  mount('/provider', id);
  const dialog = await screen.findByRole('dialog', { name: 'Set your usual hours' });
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(localStorage.getItem(providerTourKey(id))).toBe('done');
});
it('respects previous dismissals and starts only on the dashboard for a new account', async () => {
  const id = `legacy-${++counter}`;
  localStorage.setItem(onboardingKey(id, 'provider'), 'true');
  const first = mount('/provider', id);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); first.unmount();
  mount('/provider/account#services');
  await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('#services'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it.each([{ roles: ['customer'] }, { roles: ['admin', 'provider'] }])('does not show provider tours to $roles', ({ roles }) => {
  mount('/provider', `other-${++counter}`, roles);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
