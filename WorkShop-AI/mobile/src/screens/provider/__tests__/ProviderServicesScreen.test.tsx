import { act } from 'react';
import { Text, TextInput } from 'react-native';
import { I18nextProvider } from 'react-i18next';
import ProviderServicesScreen from '../ProviderServicesScreen';
import { providerApi, type ProviderWorkspace } from '../../../api/provider';
import { regionCurrency } from '../../../utils/currencies';
import i18n from '../../../i18n';

// Use Expo's installed renderer matching the app's React version.
const { create } = require('react-test-renderer');
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 60 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../../../api/provider', () => ({ providerApi: { workspace: jest.fn(), createService: jest.fn(), updateService: jest.fn() } }));
// The default currency follows the device region; tests pin it so they do not depend on the machine.
jest.mock('../../../utils/currencies', () => ({
  ...jest.requireActual('../../../utils/currencies'),
  regionCurrency: jest.fn(() => 'TRY'),
}));

const existing = {
  id: 'service-1', categoryId: 'category-1', title: 'Split AC cleaning', description: 'Filter and coil cleaning.',
  priceMinor: 12345, currency: 'AUD', skills: [], status: 'active',
};

const workspace = (): ProviderWorkspace => ({
  provider: { id: 'provider-1', userId: 'account-a' }, services: [existing],
  availability: [], serviceAreas: [], categories: [{ id: 'category-1', name: 'Cleaning', slug: 'cleaning' }], portfolio: [], credentials: [],
} as unknown as ProviderWorkspace);

let view: any;

const texts = () => view.root.findAllByType(Text).map((node: any) => node.props.children).flat().join(' ');
const inputs = () => view.root.findAllByType(TextInput);

// Presses the button whose label is this text (a heading with the same words is skipped).
function pressText(label: string) {
  const pressableOf = (text: any) => {
    let node = text;
    while (node && typeof node.props?.onPress !== 'function') node = node.parent;
    return node;
  };
  const node = view.root.findAll((item: any) => item.type === Text && item.props.children === label).map(pressableOf).find(Boolean);
  if (!node) throw new Error(`No button labelled ${label}`);
  return act(async () => { await node.props.onPress(); });
}

async function type(index: number, value: string) {
  await act(async () => { inputs()[index].props.onChangeText(value); });
}

async function renderScreen() {
  await act(async () => {
    view = create(<I18nextProvider i18n={i18n}><ProviderServicesScreen /></I18nextProvider>);
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(regionCurrency).mockReturnValue('TRY');
  await i18n.changeLanguage('en');
  jest.mocked(providerApi.workspace).mockResolvedValue(workspace());
  jest.mocked(providerApi.createService).mockImplementation(async (draft) => ({ service: { ...existing, ...draft, id: 'service-2' } }) as never);
  jest.mocked(providerApi.updateService).mockImplementation(async (id, draft) => ({ service: { ...existing, ...draft, id } }) as never);
});

afterEach(async () => {
  if (view) await act(async () => { view.unmount(); });
  view = null;
});

it('defaults a new service to the region currency and sends the price in its minor units', async () => {
  jest.mocked(regionCurrency).mockReturnValue('AUD');
  await renderScreen();
  expect(texts()).toContain('Price (AUD)');

  await type(0, 'Leaking pipe repair');
  await type(1, 'Fixes leaking pipes.');
  await type(2, '1800.5');
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));

  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({ priceMinor: 180050, currency: 'AUD' }));
});

it('uses whole units for a zero-decimal currency and explains a rejected amount', async () => {
  await renderScreen();
  await type(0, 'Washing machine repair');
  await type(1, 'All major brands.');
  await pressText('JPY');
  await type(2, '10.5');
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));

  expect(providerApi.createService).not.toHaveBeenCalled();
  expect(texts()).toContain(i18n.t('providerWorkspace.quote.amountInvalid', { digits: 0 }));

  await type(2, '1500');
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));
  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({ priceMinor: 1500, currency: 'JPY' }));
});

it('shows an existing price in major units and keeps its currency when edited', async () => {
  await renderScreen();
  await pressText(i18n.t('providerWorkspace.services.edit'));

  expect(inputs()[2].props.value).toBe('123.45');
  expect(texts()).toContain('Price (AUD)');
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));

  expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({ priceMinor: 12345, currency: 'AUD' }));
});
