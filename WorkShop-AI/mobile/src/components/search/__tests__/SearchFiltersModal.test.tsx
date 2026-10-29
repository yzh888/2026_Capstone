import { act } from 'react';
import { Text, TextInput } from 'react-native';
import { I18nextProvider } from 'react-i18next';
import { SearchFiltersModal } from '../SearchFiltersModal';
import { regionCurrency } from '../../../utils/currencies';
import i18n from '../../../i18n';

// Use Expo's installed renderer matching the app's React version.
const { create } = require('react-test-renderer');
jest.mock('@expo/vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('../LocationAutocomplete', () => ({ LocationAutocomplete: 'LocationAutocomplete' }));
// The default currency follows the device region; tests pin it so they do not depend on the machine.
jest.mock('../../../utils/currencies', () => ({
  ...jest.requireActual('../../../utils/currencies'),
  regionCurrency: jest.fn(() => 'TRY'),
}));

let view: any;

// Presses the button whose label is this text (a heading with the same words is skipped).
function pressText(label: string) {
  const pressableOf = (text: any) => {
    let node = text;
    while (node && typeof node.props?.onPress !== 'function') node = node.parent;
    return node;
  };
  const node = view.root.findAll((item: any) => item.type === Text && item.props.children === label).map(pressableOf).find(Boolean);
  if (!node) throw new Error(`No button labelled ${label}`);
  return act(async () => { node.props.onPress(); });
}

function inputWithPlaceholder(placeholder: string) {
  return view.root.findAll((node: any) => node.type === TextInput && node.props.placeholder === placeholder)[0];
}

async function renderModal(params: Record<string, string> = {}) {
  const onApply = jest.fn();
  await act(async () => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <SearchFiltersModal categories={[]} params={params} visible onApply={onApply} onClose={jest.fn()} />
      </I18nextProvider>,
    );
  });
  return onApply;
}

beforeEach(async () => {
  jest.mocked(regionCurrency).mockReturnValue('TRY');
  await i18n.changeLanguage('en');
});

afterEach(async () => {
  if (view) await act(async () => { view.unmount(); });
  view = null;
});

it('applies the price range in minor units of the chosen currency', async () => {
  const onApply = await renderModal();
  await pressText('AUD');
  await act(async () => { inputWithPlaceholder('0').props.onChangeText('50.5'); });
  await pressText(i18n.t('search.mobile.filters.showResults'));

  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ minPrice: '5050', currency: 'AUD' }));
});

it('defaults to the region currency and shows stored amounts in the URL currency', async () => {
  jest.mocked(regionCurrency).mockReturnValue('AUD');
  const onApply = await renderModal({ minPrice: '1500', currency: 'JPY' });

  expect(inputWithPlaceholder('0').props.value).toBe('1500');
  await pressText(i18n.t('search.mobile.filters.showResults'));
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ minPrice: '1500', currency: 'JPY' }));

  await act(async () => { view.unmount(); });
  const second = await renderModal();
  await pressText(i18n.t('search.mobile.filters.showResults'));
  expect(second).toHaveBeenCalledWith(expect.objectContaining({ currency: 'AUD' }));
});

it('rejects decimals that a zero-decimal currency cannot hold', async () => {
  const onApply = await renderModal({ currency: 'JPY' });
  await act(async () => { inputWithPlaceholder('0').props.onChangeText('10.5'); });
  await pressText(i18n.t('search.mobile.filters.showResults'));

  expect(onApply).not.toHaveBeenCalled();
  const texts = view.root.findAllByType(Text).map((node: any) => node.props.children).flat().join(' ');
  expect(texts).toContain(i18n.t('search.filters.priceInvalid'));
});
