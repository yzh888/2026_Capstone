import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import i18n from '../../i18n';
import HelpCenterScreen from '../HelpCenterScreen';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('keeps the typed search and selected category when the language changes', async () => {
  await render(<I18nextProvider i18n={i18n}><HelpCenterScreen /></I18nextProvider>);
  await fireEvent.press(screen.getByText('For service providers'));
  await fireEvent.changeText(screen.getByLabelText('Search questions'), 'jobs');
  expect(screen.getByText('2 questions found')).toBeTruthy();

  await act(async () => { await i18n.changeLanguage('tr'); });

  expect(screen.getByLabelText('Sorularda ara').props.value).toBe('jobs');
  // The English query no longer matches the Turkish text, but the filter and query stay as typed.
  expect(screen.getByText('0 soru bulundu')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Sorularda ara'), 'İŞLERİM');
  expect(screen.getByText('2 soru bulundu')).toBeTruthy();
  expect(screen.getByText('Hizmet sağlayıcılar için')).toBeTruthy();
});
