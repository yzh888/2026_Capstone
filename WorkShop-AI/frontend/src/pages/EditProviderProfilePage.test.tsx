import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { locationSuggestionsApi } from '../api/locationSuggestions';
import { providerApi } from '../api/provider';
import { userApi } from '../api/user';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { Credential, LocationSuggestion, PortfolioItem, ProviderProfile } from '../types/api';
import { EditProviderProfilePage } from './EditProviderProfilePage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/user', () => ({ userApi: { updateProfile: vi.fn() } }));
vi.mock('../api/locationSuggestions', () => ({ locationSuggestionsApi: { list: vi.fn() } }));
vi.mock('../api/provider', () => ({ providerApi: {
  getCurrent: vi.fn(),
  listServiceAreas: vi.fn(),
  createServiceArea: vi.fn(),
  deleteServiceArea: vi.fn(),
  listCredentials: vi.fn(),
  listPortfolio: vi.fn(),
  uploadPortfolio: vi.fn(),
  updateCurrent: vi.fn(),
} }));

const provider = {
  id: 'provider-1', businessName: 'Usta Tamir', profileDescription: '', experienceYears: 3,
  profileImageUrl: null, verificationStatus: 'verified', ratingAverage: 0, ratingCount: 0,
} as unknown as ProviderProfile;

function credential(overrides: Partial<Credential>): Credential {
  return {
    id: 'credential-1', providerId: 'provider-1', categoryId: null, credentialTypeCode: 'operating_licence',
    credentialName: null, issuer: null, issueDate: null, expiryDate: null, verificationStatus: 'pending',
    verifiedAt: null, isPublic: true, createdAt: '2026-09-01T00:00:00Z', ...overrides,
  } as Credential;
}

const parramatta: LocationSuggestion = {
  placeId: 'geoapify-parramatta', label: 'Parramatta NSW 2150, Australia', mainText: 'Parramatta',
  secondaryText: 'New South Wales, Australia', latitude: -33.815, longitude: 151.001,
  resultType: 'suburb', selectionToken: 'token-parramatta',
};

async function selectServiceArea() {
  vi.mocked(locationSuggestionsApi.list).mockResolvedValue({ suggestions: [parramatta] });
  await userEvent.type(await screen.findByRole('combobox', { name: 'Service area' }), 'Parra');
  await userEvent.click(await screen.findByRole('button', { name: /Parramatta New South Wales/ }));
}

function portfolioItem(overrides: Partial<PortfolioItem>): PortfolioItem {
  return { id: 'item-1', providerId: 'provider-1', caption: null, mediaUrl: '/portfolio/1.jpg', ...overrides } as PortfolioItem;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({ user: { displayName: 'Ayşe', phone: null }, refresh: vi.fn() } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(providerApi.getCurrent).mockResolvedValue({ provider });
  vi.mocked(providerApi.listServiceAreas).mockResolvedValue({ serviceAreas: [] } as never);
  vi.mocked(providerApi.listCredentials).mockResolvedValue({ credentials: [] } as never);
  vi.mocked(providerApi.listPortfolio).mockResolvedValue({ items: [] } as never);
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

function renderEditor() {
  return render(<MemoryRouter><EditProviderProfilePage /></MemoryRouter>);
}

it('uploads portfolio photos without an English placeholder caption', async () => {
  vi.mocked(providerApi.uploadPortfolio).mockResolvedValue({ item: portfolioItem({ id: 'new-item' }) });
  const { container } = renderEditor();
  await screen.findByRole('heading', { name: 'Portfolio' });
  const input = container.querySelectorAll<HTMLInputElement>('input[type="file"]')[2];
  const file = new File(['image'], 'kitchen.png', { type: 'image/png' });
  await userEvent.upload(input, file);

  expect(providerApi.uploadPortfolio).toHaveBeenCalledWith('provider-1', file, '');
  expect(await screen.findByAltText('Portfolio item')).toBeInTheDocument();
});

it('shows a translated fallback for portfolio items without a caption and keeps stored captions', async () => {
  vi.mocked(providerApi.listPortfolio).mockResolvedValue({ items: [
    portfolioItem({ id: 'item-1', caption: null }),
    portfolioItem({ id: 'item-2', caption: 'Mutfak dolabı' }),
  ] } as never);
  renderEditor();
  expect(await screen.findByAltText('Portfolio item')).toBeInTheDocument();
  expect(screen.getByAltText('Mutfak dolabı')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByAltText('Portfolyo öğesi')).toBeInTheDocument();
  expect(screen.getByAltText('Mutfak dolabı')).toBeInTheDocument();
});

it('labels credentials by type when no name was entered and switches language', async () => {
  vi.mocked(providerApi.listCredentials).mockResolvedValue({ credentials: [
    credential({ id: 'known', credentialTypeCode: 'operating_licence' }),
    credential({ id: 'unknown', credentialTypeCode: 'gas_safety_card' }),
    credential({ id: 'named', credentialTypeCode: 'diploma', credentialName: 'Elektrik Ustalık Belgesi' }),
  ] } as never);
  renderEditor();
  expect(await screen.findByText('Operating licence')).toBeInTheDocument();
  expect(screen.getByText('gas safety card')).toBeInTheDocument();
  expect(screen.getByText('Elektrik Ustalık Belgesi')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Ruhsat')).toBeInTheDocument();
  expect(screen.getByText('gas safety card')).toBeInTheDocument();
  expect(screen.getByText('Elektrik Ustalık Belgesi')).toBeInTheDocument();
});

it('shows localized validation messages tied to fields and keeps typed input when the language changes', async () => {
  renderEditor();
  const businessName = await screen.findByLabelText('Business name');
  const experience = screen.getByLabelText('Years of experience');
  await userEvent.clear(businessName);
  await userEvent.clear(experience);
  await userEvent.type(experience, '120');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(businessName).toHaveAttribute('aria-invalid', 'true');
  expect(businessName).toHaveFocus();
  expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  expect(businessName).toHaveAccessibleDescription('This field is required.');
  expect(experience).toHaveAccessibleDescription('Enter whole years between 0 and 100.');
  expect(providerApi.updateCurrent).not.toHaveBeenCalled();
  expect(userApi.updateProfile).not.toHaveBeenCalled();

  await act(() => i18n.changeLanguage('tr'));
  expect(businessName).toHaveAccessibleDescription('Bu alan zorunludur.');
  expect(experience).toHaveAccessibleDescription('0 ile 100 arasında tam yıl girin.');
  expect(experience).toHaveValue(120);
  expect(providerApi.updateCurrent).not.toHaveBeenCalled();
});

it('validates the service area radius with a translated message', async () => {
  await i18n.changeLanguage('tr');
  renderEditor();
  const radius = await screen.findByLabelText(/^Hizmet yarıçapı/);
  await userEvent.clear(radius);
  await userEvent.type(radius, '0');
  await userEvent.click(screen.getByRole('button', { name: '＋ Bölge ekle' }));
  expect(radius).toHaveAttribute('aria-invalid', 'true');
  expect(radius).toHaveAccessibleDescription("0'dan büyük ve en fazla 10.000 km olan bir hizmet yarıçapı girin.");
});

it('does not save unfinished number text such as "-" as 0 years', async () => {
  renderEditor();
  const experience = await screen.findByLabelText('Years of experience');
  // The browser keeps "-" or "1e" out of the value and sets badInput; jsdom cannot type it, so mark it.
  Object.defineProperty(experience, 'validity', { value: { badInput: true } });
  await userEvent.clear(experience);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  expect(experience).toHaveFocus();
  expect(experience).toHaveAttribute('aria-invalid', 'true');
  expect(experience).toHaveAccessibleDescription('Enter whole years between 0 and 100.');
  expect(providerApi.updateCurrent).not.toHaveBeenCalled();
  await act(() => i18n.changeLanguage('tr'));
  expect(experience).toHaveAccessibleDescription('0 ile 100 arasında tam yıl girin.');
});

it('does not add a service area when the radius holds unfinished number text', async () => {
  renderEditor();
  await selectServiceArea();
  const radius = await screen.findByLabelText(/^Travel radius/);
  Object.defineProperty(radius, 'validity', { value: { badInput: true } });
  await userEvent.clear(radius);
  await userEvent.click(screen.getByRole('button', { name: /Add area/ }));
  expect(radius).toHaveFocus();
  expect(radius).toHaveAttribute('aria-invalid', 'true');
});

it('shows saved service areas from the area location returned by the API', async () => {
  vi.mocked(providerApi.listServiceAreas).mockResolvedValue({ serviceAreas: [{
    id: 'area-1', providerId: 'provider-1', locationId: 'location-1', radiusKm: 12,
    location: { countryCode: 'AU', city: 'Sydney', district: 'Parramatta' },
  }] } as never);
  renderEditor();
  expect(await screen.findByText('Parramatta, Sydney')).toBeInTheDocument();
});

it('requires an area from the suggestions before adding it', async () => {
  renderEditor();
  await screen.findByRole('combobox', { name: 'Service area' });
  await userEvent.click(screen.getByRole('button', { name: /Add area/ }));
  expect(screen.getByRole('combobox', { name: 'Service area' })).toHaveFocus();
  expect(screen.getByText('Choose an area from the suggestions.')).toBeInTheDocument();
});

it('saves a new service area with its selection token instead of creating a location', async () => {
  vi.mocked(providerApi.createServiceArea).mockResolvedValue({ serviceArea: {
    id: 'area-new', providerId: 'provider-1', locationId: 'location-new', radiusKm: 15,
  } } as never);
  renderEditor();
  await selectServiceArea();
  await userEvent.click(screen.getByRole('button', { name: /Add area/ }));
  expect(screen.getByText('Parramatta NSW 2150, Australia')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(providerApi.createServiceArea).toHaveBeenCalledWith('provider-1', {
    selectionToken: 'token-parramatta',
    radiusKm: 15,
  }));
  expect(providerApi.createServiceArea).toHaveBeenCalledTimes(1);
});
