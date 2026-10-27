import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { serviceRequestsApi } from '../../../api/serviceRequests';
import i18n from '../../../i18n';
import type { ServiceRequest } from '../../../types/serviceRequests';
import { ProviderQuoteForm } from '../ProviderQuoteForm';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const request = { id: 'request-1', currency: 'TRY' } as ServiceRequest;

afterEach(async () => {
  await act(async () => { await i18n.changeLanguage('en'); });
  jest.restoreAllMocks();
});

it('keeps typed quote input and errors across a language switch without resubmitting', async () => {
  const createQuote = jest.spyOn(serviceRequestsApi, 'createQuote');
  await render(
    <I18nextProvider i18n={i18n}>
      <ProviderQuoteForm onSubmitted={jest.fn()} request={request} />
    </I18nextProvider>,
  );

  await fireEvent.changeText(screen.getByLabelText('Quote description'), 'Includes parts and labour.');
  await fireEvent.press(screen.getByText('Send Quote'));
  expect(await screen.findByText('Enter a positive amount with up to 2 decimal places.')).toBeTruthy();

  await act(async () => { await i18n.changeLanguage('tr'); });

  expect(screen.getByText('Teklifi Gönder')).toBeTruthy();
  expect(screen.getByDisplayValue('Includes parts and labour.')).toBeTruthy();
  expect(screen.getByText('En fazla 2 ondalık basamaklı, sıfırdan büyük bir tutar girin.')).toBeTruthy();
  expect(createQuote).not.toHaveBeenCalled();
}, 20000); // the first render in a fresh Jest cache can be slow
