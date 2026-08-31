import { ApiError } from '../api/client';

export function messageForError(error: unknown) {
  if (error instanceof ApiError) {
    const detail = error.details?.details?.map((item) => item.message).join(' ');
    return detail || error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
