import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import App from '../App';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../pages/DashboardPage', () => ({ DashboardPage: () => <p>Customer home</p> }));
vi.mock('../pages/ProviderDashboardPage', () => ({ ProviderDashboardPage: () => <p>Provider home</p> }));
vi.mock('../pages/ProfilePage', () => ({ ProfilePage: ({ workspace }: { workspace: string }) => <p>{workspace} account</p> }));
vi.mock('../pages/SearchResultsPage', () => ({ SearchResultsPage: () => { const location = useLocation(); return <p>Search URL: {location.pathname}{location.search}</p>; } }));
vi.mock('../pages/MessagesPage', () => ({ MessagesPage: () => { const location = useLocation(); return <p>Messages URL: {location.pathname}{location.search}</p>; } }));
vi.mock('../components/onboarding/ProviderTour', () => ({ ProviderTour: () => null }));
beforeEach(() => vi.mocked(useAuth).mockReturnValue({ isLoading: false, isAuthenticated: true, user: { id: 'dual', roles: ['customer', 'provider'] } } as ReturnType<typeof useAuth>));
afterEach(cleanup);
function mount(path: string) { render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>); }
it('defaults a dual-role login to the provider workspace without customer navigation', () => {
  mount('/'); expect(screen.getByText('Provider home')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Search' })).not.toBeInTheDocument();
});
it('redirects a dual-role customer account path to the provider account', () => {
  mount('/customer/account'); expect(screen.getByText('provider account')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
});
it('sends a dual-role legacy search link to the provider dashboard', () => {
  mount('/search/results?q=plumbing&page=2');
  expect(screen.getByText('Provider home')).toBeInTheDocument();
});
it('maps old customer-context message links to the provider workspace for a dual-role account', () => {
  mount('/messages/conversation-1?view=customer');
  expect(screen.getByText('Messages URL: /provider/messages/conversation-1')).toBeInTheDocument();
});
it('maps new enquiry links to the provider workspace for a dual-role account', () => {
  mount('/messages/new?providerId=provider-1&serviceRequestId=request-1');
  expect(screen.getByText('Messages URL: /provider/messages/new?providerId=provider-1&serviceRequestId=request-1')).toBeInTheDocument();
});
it('keeps old services and availability links reachable through provider account sections', () => {
  mount('/provider/services');
  expect(screen.getByText('provider account')).toBeInTheDocument();
  cleanup();
  mount('/provider/availability');
  expect(screen.getByText('provider account')).toBeInTheDocument();
});
