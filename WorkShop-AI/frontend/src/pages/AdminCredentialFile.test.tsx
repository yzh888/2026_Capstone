import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { adminCredentialsApi, type AdminCredential } from '../api/adminCredentials';
import { ApiError } from '../api/client';
import i18n from '../i18n';
import { AdminCredentialFile } from './AdminCredentialFile';

vi.mock('../api/adminCredentials', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/adminCredentials')>(),
  adminCredentialsApi: { file: vi.fn() },
}));

const credential = { id: 'credential-1', credentialName: 'Electrical licence', credentialTypeCode: 'professional_licence', originalFilename: 'licence.pdf' } as AdminCredential;

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:credential');
  URL.revokeObjectURL = vi.fn();
});

afterEach(async () => {
  cleanup();
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
});

it('shows a file error in the current language without loading the file again', async () => {
  vi.mocked(adminCredentialsApi.file).mockRejectedValue(new ApiError('Not found', 404, 'NOT_FOUND', undefined));
  render(<AdminCredentialFile providerId="provider-1" credential={credential} />);
  await userEvent.click(screen.getByRole('button', { name: /^View material/ }));
  expect(await screen.findByText('The credential file is missing or no longer available.')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Belge dosyası eksik veya artık kullanılamıyor.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Dosyayı yeniden dene' })).toBeInTheDocument();
  expect(adminCredentialsApi.file).toHaveBeenCalledTimes(1);
});

it('labels the credential viewer in Turkish', async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(adminCredentialsApi.file).mockResolvedValue({ blob: new Blob(['%PDF'], { type: 'application/pdf' }), disposition: 'attachment; filename="licence.pdf"' });
  render(<AdminCredentialFile providerId="provider-1" credential={credential} />);
  await userEvent.click(screen.getByRole('button', { name: /^Belgeyi görüntüle/ }));
  expect(await screen.findByRole('link', { name: 'licence.pdf dosyasını indir' })).toHaveAttribute('download', 'licence.pdf');
  expect(screen.getByLabelText('Belge PDF önizlemesi')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Belgeyi kapat' })).toBeInTheDocument();
});
