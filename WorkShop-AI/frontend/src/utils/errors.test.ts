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

  it('keeps the backend message for a code without a translation', () => {
    const error = new ApiError('Provider profile was not found.', 404, 'PROVIDER_NOT_FOUND', undefined);
    expect(messageForError(error)).toBe('Provider profile was not found.');
  });

  it('follows the current language', async () => {
    await i18n.changeLanguage('en');
    expect(messageForError('NAME_TOO_SHORT')).toBe('Name must contain at least 2 characters.');
  });
});
