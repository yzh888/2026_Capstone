import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import i18n from '../i18n';
import { messageForError } from './errors';

beforeEach(async () => {
  await i18n.changeLanguage('tr');
});

describe('messageForError', () => {
  it('translates a backend error code', () => {
    const error = new ApiError('Email or password is incorrect.', 401, 'INVALID_CREDENTIALS', undefined);
    expect(messageForError(error)).toBe('E-posta adresi veya şifre hatalı.');
  });

  it('translates the HTTP fallback used when the server sends no JSON body', () => {
    const error = new ApiError('The server encountered an error. Please try again.', 500, 'HTTP_ERROR', undefined);
    expect(messageForError(error)).toBe('Sunucuda bir hata oluştu. Lütfen tekrar deneyin.');
  });

  it('translates the backend server error code in both languages', async () => {
    const error = new ApiError('An unexpected error occurred.', 500, 'INTERNAL_SERVER_ERROR', undefined);
    expect(messageForError(error)).toBe('Beklenmeyen bir hata oluştu.');
    await i18n.changeLanguage('en');
    expect(messageForError(error)).toBe('An unexpected error occurred.');
  });

  it('uses a Turkish status fallback for a code without a translation', () => {
    const error = new ApiError('Something unusual happened.', 404, 'SOME_UNKNOWN_CODE', undefined);
    expect(messageForError(error)).toBe(i18n.t('errors.http.404'));
  });

  it('shows the API message unchanged in English', async () => {
    await i18n.changeLanguage('en');
    const error = new ApiError('Network unavailable', null, 'NETWORK_ERROR', undefined);
    expect(messageForError(error)).toBe('Network unavailable');
  });

  it('handles structured scheduling details in both languages', async () => {
    const error = new ApiError('Choose a different service time.', 409, 'QUOTE_TIME_CONFIRMATION_REQUIRED', { details: { proposedStartAt: '2035-01-10T00:00:00Z', availability: { status: 'partial' } } });
    expect(messageForError(error)).toBe(i18n.t('errors.QUOTE_TIME_CONFIRMATION_REQUIRED'));
    await i18n.changeLanguage('en');
    expect(messageForError(error)).toBe('Choose a different service time.');
  });

  it('follows the current language', async () => {
    await i18n.changeLanguage('en');
    expect(messageForError('NAME_TOO_SHORT')).toBe('Name must contain at least 2 characters.');
  });

  it('translates a nested validation field by its last name', () => {
    const error = new ApiError('Invalid', 400, 'VALIDATION_ERROR', { code: 'VALIDATION_ERROR', message: 'Invalid', details: [{ field: 'credentials.0.credentialId', message: 'Invalid uuid' }] } as never);
    expect(messageForError(error)).toBe(i18n.t('errors.field.credentialId'));
    expect(messageForError(error)).not.toBe(i18n.t('errors.VALIDATION_ERROR'));
  });
});
