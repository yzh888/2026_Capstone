import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';

import { TranslatableError } from '@/src/utils/errors';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

GoogleSignin.configure({
  webClientId,
  offlineAccess: false,
});

// The Google SDK reports failures with status codes; turn them into messages the app can translate.
function googleErrorFor(error: unknown) {
  if (!isErrorWithCode(error)) return new TranslatableError('errors.GOOGLE_AUTH_FAILED');
  switch (error.code) {
    case statusCodes.SIGN_IN_CANCELLED:
      return new TranslatableError('errors.GOOGLE_AUTH_DENIED');
    case statusCodes.IN_PROGRESS:
      return new TranslatableError('mobileAuth.google.inProgress');
    case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
      return new TranslatableError('mobileAuth.google.playServicesUnavailable');
    default:
      return new TranslatableError('errors.GOOGLE_AUTH_FAILED');
  }
}

export async function obtainGoogleIdToken(): Promise<string | null> {
  if (!webClientId) {
    throw new TranslatableError('mobileAuth.google.notConfigured');
  }

  let response;
  try {
    await GoogleSignin.hasPlayServices({
      showPlayServicesUpdateDialog: true,
    });
    response = await GoogleSignin.signIn();
  } catch (error) {
    throw googleErrorFor(error);
  }

  if (!isSuccessResponse(response)) {
    return null;
  }

  const idToken = response.data.idToken;

  if (!idToken) {
    throw new TranslatableError('mobileAuth.google.noIdToken');
  }

  return idToken;
}
