import { act } from 'react';
import { Switch, Text, TextInput } from 'react-native';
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
jest.mock('../../../api/provider', () => ({ providerApi: { workspace: jest.fn(), createService: jest.fn(), generateServiceDescription: jest.fn(), getServicePricing: jest.fn(), updateService: jest.fn() } }));
// The default currency follows the device region; tests pin it so they do not depend on the machine.
jest.mock('../../../utils/currencies', () => ({
  ...jest.requireActual('../../../utils/currencies'),
  regionCurrency: jest.fn(() => 'TRY'),
}));

const existing = {
  id: 'service-1', categoryId: 'category-1', title: 'Split AC cleaning', description: 'Filter and coil cleaning.',
  priceMinor: 12345, currency: 'AUD', skills: [], status: 'active',
};
const generatedDraft = { description: 'AI-generated service description.', language: 'en' as const, modelVersion: 'test-model', promptVersion: 'test-prompt' };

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

function pressLabel(label: string) {
  const node = view.root.findAll((item: any) => item.props.accessibilityLabel === label && typeof item.props.onPress === 'function')[0];
  if (!node) throw new Error(`No button with accessibility label ${label}`);
  return act(async () => { await node.props.onPress(); });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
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
  jest.mocked(providerApi.generateServiceDescription).mockResolvedValue({ draft: generatedDraft });
  jest.mocked(providerApi.getServicePricing).mockResolvedValue({ pricing: { details: null } });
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

  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({
    priceMinor: 180050,
    currency: 'AUD',
    pricing: {
      priceKind: 'fixed',
      unit: 'job',
      inclusions: { labor: true, materials: false, tax: true, travel: true },
    },
  }));
}, 10_000);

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

it('submits changed structured price details with a new service', async () => {
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Interior and exterior windows.');
  await type(2, '50');
  await pressText(i18n.t('providerWorkspace.serviceForm.priceDetails'));
  await pressText(i18n.t('providerWorkspace.serviceForm.priceBasisOptions.rate-item'));
  await act(async () => { view.root.findAllByType(Switch)[1].props.onValueChange(true); });
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));

  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({
    pricing: {
      priceKind: 'rate',
      unit: 'item',
      inclusions: { labor: true, materials: true, tax: true, travel: true },
    },
  }));
});

it('loads an existing declaration before updating the service', async () => {
  jest.mocked(providerApi.getServicePricing).mockResolvedValueOnce({ pricing: { details: {
    basis: { price_kind: 'rate', unit: 'hour', quantity: '1' },
    scope: { inclusions: { labor: 'included', materials: 'excluded', tax: 'excluded', travel: 'not_applicable' } },
  } } });
  await renderScreen();
  await pressText(i18n.t('providerWorkspace.services.edit'));
  await pressText(i18n.t('providerWorkspace.serviceForm.priceDetails'));
  expect(texts()).toContain(i18n.t('providerWorkspace.serviceForm.priceBasisOptions.rate-hour'));
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));

  expect(providerApi.getServicePricing).toHaveBeenCalledWith('service-1');
  expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({
    pricing: {
      priceKind: 'rate',
      unit: 'hour',
      inclusions: { labor: true, materials: false, tax: false, travel: false },
    },
  }));
});

it('blocks an update when current price details cannot be loaded and allows retry', async () => {
  jest.mocked(providerApi.getServicePricing).mockRejectedValueOnce(new Error('offline'));
  await renderScreen();
  await pressText(i18n.t('providerWorkspace.services.edit'));
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));
  expect(providerApi.updateService).not.toHaveBeenCalled();
  expect(texts()).toContain(i18n.t('providerWorkspace.serviceEditor.priceDetailsLoadFailed'));

  await pressText(i18n.t('providerWorkspace.serviceEditor.retryPriceDetails'));
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));
  expect(providerApi.getServicePricing).toHaveBeenCalledTimes(2);
  expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({
    pricing: {
      priceKind: 'fixed',
      unit: 'job',
      inclusions: { labor: true, materials: false, tax: true, travel: true },
    },
  }));
});

it('sends the Web description protocol and keeps the generated result separate from the form', async () => {
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Current manual description.');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));

  expect(providerApi.generateServiceDescription).toHaveBeenCalledWith({
    categoryName: 'Cleaning',
    title: 'Window cleaning',
    skills: [],
    serviceDetails: 'Current manual description.',
    tone: 'professional',
    language: 'en',
  }, expect.anything());
  expect(inputs()[1].props.value).toBe('Current manual description.');
  expect(texts()).toContain(generatedDraft.description);
  expect(providerApi.createService).not.toHaveBeenCalled();
  expect(providerApi.updateService).not.toHaveBeenCalled();
});

it('uses an AI draft only after confirmation', async () => {
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Current manual description.');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  await pressText(i18n.t('providerWorkspace.serviceForm.useDraft'));

  expect(inputs()[1].props.value).toBe(generatedDraft.description);
  expect(texts()).not.toContain(i18n.t('providerWorkspace.serviceForm.draftTitle'));
  expect(providerApi.createService).not.toHaveBeenCalled();
});

it('discards an AI draft without changing the existing description', async () => {
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Keep this manual description.');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  await pressText(i18n.t('providerWorkspace.serviceForm.discardDraft'));

  expect(inputs()[1].props.value).toBe('Keep this manual description.');
  expect(texts()).not.toContain(generatedDraft.description);
});

it('does not request a description without a selected category or a valid title', async () => {
  await renderScreen();
  await type(0, 'A');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(providerApi.generateServiceDescription).not.toHaveBeenCalled();
  expect(texts()).toContain(i18n.t('errors.field.title'));

  await act(async () => { view.unmount(); });
  view = null;
  jest.mocked(providerApi.workspace).mockResolvedValue({ ...workspace(), categories: [] });
  await renderScreen();
  await type(0, 'Valid service title');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(providerApi.generateServiceDescription).not.toHaveBeenCalled();
  expect(texts()).toContain(i18n.t('providerWorkspace.serviceForm.generateMissingInput'));
});

it('uses Turkish for a Turkish session and sends the current service skills', async () => {
  await i18n.changeLanguage('tr');
  jest.mocked(providerApi.workspace).mockResolvedValue({ ...workspace(), services: [{ ...existing, skills: ['HVAC', ' filters '] }] } as ProviderWorkspace);
  await renderScreen();
  await pressText(i18n.t('providerWorkspace.services.edit'));
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));

  expect(providerApi.generateServiceDescription).toHaveBeenCalledWith(expect.objectContaining({
    categoryName: 'Cleaning',
    title: existing.title,
    skills: ['HVAC', 'filters'],
    serviceDetails: existing.description,
    tone: 'professional',
    language: 'tr',
  }), expect.anything());
});

it('keeps normal saving available after description generation fails', async () => {
  jest.mocked(providerApi.generateServiceDescription).mockRejectedValueOnce(new Error('offline'));
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Manual description remains available.');
  await type(2, '50');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(texts()).toContain(i18n.t('providerWorkspace.serviceEditor.generateDescriptionFailed'));
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));

  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({ description: 'Manual description remains available.' }));
});

it('does not let an old generation request or draft pollute another service', async () => {
  const pending = deferred<{ draft: typeof generatedDraft }>();
  const second = { ...existing, id: 'service-2', title: 'Second service', description: 'Second service description.' };
  jest.mocked(providerApi.workspace).mockResolvedValue({ ...workspace(), services: [existing, second] } as unknown as ProviderWorkspace);
  jest.mocked(providerApi.generateServiceDescription).mockReturnValueOnce(pending.promise);
  await renderScreen();
  await pressLabel(i18n.t('providerWorkspace.serviceEditor.editService', { title: existing.title }));
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  await pressLabel(i18n.t('providerWorkspace.serviceEditor.editService', { title: second.title }));
  await act(async () => { pending.resolve({ draft: generatedDraft }); await pending.promise; });

  expect(inputs()[0].props.value).toBe(second.title);
  expect(inputs()[1].props.value).toBe(second.description);
  expect(texts()).not.toContain(generatedDraft.description);
});

it('prevents concurrent duplicate description requests', async () => {
  const pending = deferred<{ draft: typeof generatedDraft }>();
  jest.mocked(providerApi.generateServiceDescription).mockReturnValueOnce(pending.promise);
  await renderScreen();
  await type(0, 'Window cleaning');
  const label = i18n.t('providerWorkspace.serviceForm.generateDescription');
  await pressText(label);
  await pressText(i18n.t('providerWorkspace.serviceForm.generating'));
  expect(providerApi.generateServiceDescription).toHaveBeenCalledTimes(1);
  await act(async () => { pending.resolve({ draft: generatedDraft }); await pending.promise; });
});

it('shows the title validation beside the title input for empty and one-character values', async () => {
  await renderScreen();
  const titleError = i18n.t('errors.field.title');

  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(providerApi.generateServiceDescription).not.toHaveBeenCalled();
  expect(inputs()[0].parent?.findAllByType(Text).some((node: any) => node.props.children === titleError)).toBe(true);

  await type(0, 'A');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(providerApi.generateServiceDescription).not.toHaveBeenCalled();
  expect(inputs()[0].parent?.findAllByType(Text).some((node: any) => node.props.children === titleError)).toBe(true);
});

it('creates and edits comma-separated skills and sends the current input to AI generation', async () => {
  await renderScreen();
  await type(0, 'Window cleaning');
  await type(1, 'Interior and exterior windows.');
  await type(2, '50');
  await type(3, ' Glass repair, , Installation ');
  await pressText(i18n.t('providerWorkspace.serviceForm.generateDescription'));
  expect(providerApi.generateServiceDescription).toHaveBeenCalledWith(expect.objectContaining({ skills: ['Glass repair', 'Installation'] }), expect.anything());
  await pressText(i18n.t('providerWorkspace.dashboard.addService'));
  expect(providerApi.createService).toHaveBeenCalledWith(expect.objectContaining({ skills: ['Glass repair', 'Installation'] }));

  await pressText(i18n.t('providerWorkspace.services.edit'));
  expect(inputs()[3].props.value).toBe('Glass repair, Installation');
  await type(3, 'Repair, Diagnostics');
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));
  expect(providerApi.updateService).toHaveBeenCalledWith('service-2', expect.objectContaining({ skills: ['Repair', 'Diagnostics'] }));
});

it('reads and saves the same active, draft and inactive statuses exposed by Web', async () => {
  await renderScreen();
  await pressText(i18n.t('providerWorkspace.services.edit'));
  await pressText(i18n.t('providerWorkspace.serviceStatus.draft'));
  await pressText(i18n.t('providerWorkspace.serviceForm.save'));
  expect(providerApi.updateService).toHaveBeenCalledWith('service-1', expect.objectContaining({ status: 'draft' }));
  expect(texts()).toContain(i18n.t('providerWorkspace.serviceStatus.draft'));
});
