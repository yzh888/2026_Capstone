import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { messageForError } from './errors';

describe('messageForError', () => {
  it('uses validation detail instead of rendering an object', () => {
    const error = new ApiError('Invalid request', 400, 'VALIDATION_ERROR', { details: [{ field: 'body.email', message: 'Enter a valid email address.' }] });
    expect(messageForError(error)).toBe('Enter a valid email address.');
  });

  it('normalizes unknown failures', () => {
    expect(messageForError({ unexpected: true })).toBe('Something went wrong. Please try again.');
  });
});
