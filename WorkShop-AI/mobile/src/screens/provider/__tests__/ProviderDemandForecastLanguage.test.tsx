import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { demandForecastApi } from '../../../api/demandForecast';
import i18n from '../../../i18n';
import ProviderDemandForecastScreen from '../ProviderDemandForecastScreen';

jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);

jest.mock('../../../api/demandForecast', () => ({
  demandForecastApi: { catalogue: jest.fn(), forecast: jest.fn() },
}));
jest.mock('../../../components/provider/ProviderScreen', () => ({
  ProviderScreen: ({ children }: { children: React.ReactNode }) => children,
}));

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  jest.mocked(demandForecastApi.catalogue).mockResolvedValue({ categories: ['plumbing'], supportedCategories: ['plumbing'], regions: ['Şahinbey'] });
  jest.mocked(demandForecastApi.forecast).mockResolvedValue({
    category: 'plumbing', region: 'Şahinbey', history: [],
    forecast: [{ date: '2026-11-03', predicted: 1100.25, low: 1000.15, high: 1200.35 }],
    model: { name: 'Demo model', trainingEnd: '2026-11-03', source: 'Municipal data', isProxy: true, notice: 'Source notice' },
  });
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('localizes forecast values and calendar dates without requesting a new forecast', async () => {
  await render(<I18nextProvider i18n={i18n}><ProviderDemandForecastScreen /></I18nextProvider>);
  await screen.findByText('Şahinbey');
  await fireEvent.press(screen.getByText('Generate forecast'));

  expect(await screen.findByText('observed range 1,000.15–1,200.35')).toBeTruthy();
  expect(screen.getByText(/training data through 3 Nov 2026/)).toBeTruthy();
  await act(async () => { await i18n.changeLanguage('tr'); });

  expect(screen.getByText('gözlenen aralık 1.000,15–1.200,35')).toBeTruthy();
  expect(screen.getByText(/3 Kas 2026 tarihine kadarki eğitim verisi/)).toBeTruthy();
  expect(demandForecastApi.catalogue).toHaveBeenCalledTimes(1);
  expect(demandForecastApi.forecast).toHaveBeenCalledTimes(1);
  expect(demandForecastApi.forecast).toHaveBeenCalledWith('plumbing', 'Şahinbey', 7, expect.any(AbortSignal));
});
