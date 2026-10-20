const languages = Object.freeze({ en: 'English', tr: 'Turkish' });

// The conversation keeps the locale it was created with; unsupported or absent locales fall back to English.
function outputLanguage(locale) {
  let code = 'en';
  try {
    const [canonical] = Intl.getCanonicalLocales(locale || []);
    const base = canonical ? canonical.split('-')[0].toLowerCase() : null;
    if (base && languages[base]) code = base;
  } catch { code = 'en'; }
  return { code, name: languages[code] };
}

module.exports = { outputLanguage, outputLanguages: languages };
