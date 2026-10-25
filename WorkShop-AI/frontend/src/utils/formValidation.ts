import type { UserMessage } from './errors';

export type FieldErrors<Field extends string> = Partial<Record<Field, UserMessage>>;

// The browser's own rule for type="email" values (HTML living standard).
const EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function isEmail(value: string) {
  return EMAIL_PATTERN.test(value.trim());
}

export function fieldErrorId(inputId: string) {
  return `${inputId}-error`;
}

// Accessibility attributes for an input that may have a validation message.
export function invalidFieldProps(inputId: string, error: UserMessage | undefined) {
  return {
    id: inputId,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? fieldErrorId(inputId) : undefined,
  };
}

// Moves focus to the first field (in the order of `inputIds`) that has an error.
export function focusFirstInvalid<Field extends string>(inputIds: Record<Field, string>, errors: FieldErrors<Field>) {
  const field = (Object.keys(inputIds) as Field[]).find((key) => errors[key]);
  if (field) document.getElementById(inputIds[field])?.focus();
}
