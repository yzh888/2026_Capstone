import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { locationSuggestionsApi } from '../api/locationSuggestions';
import { providerApi } from '../api/provider';
import { providerVerificationApi } from '../api/providerVerification';
import { userApi } from '../api/user';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { Credential, LocationSuggestion, PortfolioItem, ProviderProfile } from '../types/api';
import { EditProviderProfilePage } from './EditProviderProfilePage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/providerVerification',()=>({providerVerificationApi:{business:vi.fn(),save:vi.fn(),list:vi.fn(),submit:vi.fn()}}));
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
  uploadCredential: vi.fn(),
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
  vi.mocked(providerVerificationApi.business).mockResolvedValue({businessDetails:null});
  vi.mocked(providerVerificationApi.list).mockResolvedValue({submissions:[],pagination:{page:1,limit:1,total:0,totalPages:0}});
  vi.mocked(useAuth).mockReturnValue({ user: { displayName: 'Ayşe', phone: null }, refresh: vi.fn(), updateUser: vi.fn() } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(providerApi.getCurrent).mockResolvedValue({ provider });
  vi.mocked(providerApi.updateCurrent).mockResolvedValue({ provider });
  vi.mocked(userApi.updateProfile).mockResolvedValue({ user: { displayName: 'Ayşe', phone: null } } as never);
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

it('updates uploaded certificates and reminds the provider to submit without creating an application',async()=>{
 vi.mocked(useAuth).mockReturnValue({user:{id:'owner',displayName:'Pat',phone:null}} as unknown as ReturnType<typeof useAuth>);
 vi.mocked(providerApi.getCurrent).mockResolvedValue({provider:{...provider,userId:'owner'}});
 const uploaded=credential({credentialName:'Dedicated licence',originalFilename:'test.pdf'});
 vi.mocked(providerApi.uploadCredential).mockResolvedValue({credential:uploaded});
 const view=renderEditor();await screen.findByRole('heading',{name:'Certificates'});
 const input=view.container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1];await userEvent.upload(input,new File(['test document'],'test.pdf',{type:'application/pdf'}));
 expect(await screen.findByText('Dedicated licence')).toBeInTheDocument();expect(screen.getByText('Documents uploaded. Submit an application to begin the review.')).toBeInTheDocument();expect(providerVerificationApi.submit).not.toHaveBeenCalled();expect(providerVerificationApi.save).not.toHaveBeenCalled();
});


it('keeps profile feedback beside Save changes, uses response data and makes no refresh reads', async () => {
  const user = userEvent.setup();
  vi.mocked(providerApi.updateCurrent).mockResolvedValue({ provider });
  vi.mocked(userApi.updateProfile).mockResolvedValue({ user: { displayName: 'Ayşe', phone: null } } as never);
  renderEditor();
  const button = await screen.findByRole('button', { name: 'Save changes' });
  await user.click(button);
  const status = await screen.findByText('Profile changes saved.');
  expect(button.parentElement).toContainElement(status);
  expect(providerApi.getCurrent).toHaveBeenCalledTimes(1);
  expect(providerApi.listCredentials).toHaveBeenCalledTimes(1);
  expect(useAuth().refresh).not.toHaveBeenCalled();
  expect(useAuth().updateUser).toHaveBeenCalledTimes(1);
  await user.type(screen.getByLabelText('Business name'), ' changed');
  expect(screen.queryByText('Profile changes saved.')).not.toBeInTheDocument();
});

it('locks repeated profile submits synchronously and preserves edited input on failure', async () => {
  let reject!: (error: Error) => void;
  vi.mocked(providerApi.updateCurrent).mockReturnValue(new Promise((_, fail) => { reject = fail; }));
  vi.mocked(userApi.updateProfile).mockResolvedValue({ user: {} } as never);
  renderEditor();
  const button = await screen.findByRole('button', { name: 'Save changes' });
  const name = screen.getByLabelText('Business name');
  fireEvent.change(name, { target: { value: 'Retained name' } });
  act(() => { fireEvent.submit(button.closest('form')!); fireEvent.submit(button.closest('form')!); });
  expect(providerApi.updateCurrent).toHaveBeenCalledTimes(1);
  expect(userApi.updateProfile).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await act(async () => reject(new Error('Could not save profile')));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save profile');
  expect(name).toHaveValue('Retained name');
  expect(screen.queryByText('Profile changes saved.')).not.toBeInTheDocument();
  expect(providerApi.getCurrent).toHaveBeenCalledTimes(1);
});

it('uses Turkish public-save feedback', async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(providerApi.updateCurrent).mockResolvedValue({ provider });
  vi.mocked(userApi.updateProfile).mockResolvedValue({ user: {} } as never);
  renderEditor();
  fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri kaydet' }));
  expect(await screen.findByText('Profil değişiklikleri kaydedildi.')).toHaveAttribute('role', 'status');
});

it('keeps saved service-area identifiers locally so another save does not create the area twice',async()=>{
 vi.mocked(providerApi.updateCurrent).mockResolvedValue({provider});vi.mocked(userApi.updateProfile).mockResolvedValue({user:{}} as never);
 vi.mocked(providerApi.createServiceArea).mockResolvedValue({serviceArea:{id:'area-saved'}} as never);
 renderEditor();await screen.findByRole('button',{name:'Save changes'});
 await selectServiceArea();
 fireEvent.click(screen.getByRole('button',{name:/Add area/}));fireEvent.click(screen.getByRole('button',{name:'Save changes'}));await screen.findByText('Profile changes saved.');
 fireEvent.click(screen.getByRole('button',{name:'Save changes'}));await screen.findByText('Profile changes saved.');
 expect(providerApi.createServiceArea).toHaveBeenCalledTimes(1);expect(providerApi.createServiceArea).toHaveBeenCalledWith('provider-1',{selectionToken:'token-parramatta',radiusKm:15});expect(providerApi.getCurrent).toHaveBeenCalledTimes(1);
});

it('retries only failed area deletions after a partial failure', async () => {
  vi.mocked(providerApi.listServiceAreas).mockResolvedValue({ serviceAreas: [
    { id: 'area-a', providerId: provider.id, locationId: 'location-a', radiusKm: 10, location: { countryCode: 'AU', city: 'Sydney', district: 'Parramatta' } },
    { id: 'area-b', providerId: provider.id, locationId: 'location-b', radiusKm: 15, location: { countryCode: 'AU', city: 'Sydney', district: 'Chatswood' } },
  ] } as never);
  vi.mocked(providerApi.deleteServiceArea).mockImplementation(async id => {
    if (id === 'area-b') throw new Error('Could not delete area');
    return { message: 'Deleted' };
  });
  renderEditor();
  await screen.findByText('Parramatta, Sydney');
  await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete area');
  vi.mocked(providerApi.deleteServiceArea).mockResolvedValue({ message: 'Deleted' });
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Profile changes saved.');
  expect(vi.mocked(providerApi.deleteServiceArea).mock.calls.map(([id]) => id)).toEqual(['area-a', 'area-b', 'area-b']);
});

it('does not recreate an area saved before a later area fails', async () => {
  let attempts = 0;
  vi.mocked(providerApi.createServiceArea).mockImplementation(async (_id, payload) => {
    if (payload.selectionToken === 'token-second' && attempts++ === 0) throw new Error('Second area failed');
    return { serviceArea: { id: payload.selectionToken, providerId: provider.id, locationId: 'saved-location', radiusKm: payload.radiusKm } } as never;
  });
  renderEditor();
  await selectServiceArea();
  await userEvent.click(screen.getByRole('button', { name: /Add area/ }));
  vi.mocked(locationSuggestionsApi.list).mockResolvedValue({ suggestions: [{ ...parramatta, placeId: 'second-place', selectionToken: 'token-second' }] });
  await userEvent.type(screen.getByRole('combobox', { name: 'Service area' }), 'Parra');
  await userEvent.click(await screen.findByRole('button', { name: /Parramatta New South Wales/ }));
  await userEvent.click(screen.getByRole('button', { name: /Add area/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Second area failed');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Profile changes saved.');
  expect(vi.mocked(providerApi.createServiceArea).mock.calls.map(([, body]) => body.selectionToken)).toEqual(['token-parramatta', 'token-second', 'token-second']);
});
