import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { I18nextProvider } from 'react-i18next';

import i18n, { restoreSavedLanguage } from './index';

// Startup never waits longer than this for storage before showing the default language.
const RESTORE_TIMEOUT_MS = 2000;

const LanguageReadyContext = createContext(true);

export function LanguageProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const finish = () => { if (active) setReady(true); };
    const timer = setTimeout(finish, RESTORE_TIMEOUT_MS);
    restoreSavedLanguage().catch(() => undefined).finally(() => {
      clearTimeout(timer);
      finish();
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <LanguageReadyContext.Provider value={ready}>{children}</LanguageReadyContext.Provider>
    </I18nextProvider>
  );
}

/** False only while the saved language is being read during startup. */
export function useLanguageReady() {
  return useContext(LanguageReadyContext);
}
