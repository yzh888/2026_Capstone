import type { i18n as I18n } from 'i18next';

type ServerTextGroup = 'guidance' | 'suggestions' | 'recommendation' | 'preview' | 'reasons';

/** Shows a server message in the current language when its code is known, otherwise the server's own text. */
export function serverText(i18n: I18n, group: ServerTextGroup, code: string | null | undefined, fallback: string, values?: Record<string, string>) {
  const key = `search.serverText.${group}.${code}`;
  return code && i18n.exists(key) ? i18n.t(key as never, values ?? {}) as string : fallback;
}
