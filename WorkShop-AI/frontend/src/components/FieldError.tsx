import { useTranslation } from 'react-i18next';
import { userMessageText, type UserMessage } from '../utils/errors';
import { fieldErrorId } from '../utils/formValidation';

export function FieldError({ inputId, error }: { inputId: string; error: UserMessage | undefined }) {
  useTranslation();
  if (!error) return null;
  return <small id={fieldErrorId(inputId)} className="error-copy" role="alert">{userMessageText(error)}</small>;
}
