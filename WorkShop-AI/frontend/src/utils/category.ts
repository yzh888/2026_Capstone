import i18n from '../i18n';

// Category names come from the database in English. The six seeded categories
// have translations keyed by slug; any other category keeps its stored name.
export function categoryLabel(name: string, slug?: string | null) {
  const key = slug || name.trim().toLowerCase().replace(/\s+/g, '-');
  return i18n.t(`categories.${key}`, { defaultValue: name });
}
