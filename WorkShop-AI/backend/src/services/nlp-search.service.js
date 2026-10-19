const DATE_WORD_OFFSETS = { today: 0, tomorrow: 1 };

// MVP prototype representative times only — the project docs do not define
// time-of-day boundaries, so these three are just reasonable stand-ins.
const TIME_OF_DAY = { morning: '09:00', afternoon: '14:00', evening: '18:00' };

// Preserve common names for seeded categories. When an active catalogue is
// supplied, these aliases only apply while their target slug is available.
const CATEGORY_ALIASES = [
  { slug: 'electrician', pattern: /\b(?:an? )?electricians?\b/i },
  { slug: 'plumbing', pattern: /\b(?:an? )?(?:plumbers?|plumbing)\b/i },
  { slug: 'cleaning', pattern: /\b(?:an? )?(?:cleaners?|cleaning)\b/i },
  { slug: 'locksmith', pattern: /\b(?:an? )?locksmiths?\b/i },
  { slug: 'air-conditioner-maintenance', pattern: /\b(?:an? )?(?:air[\s-]conditioners?|air[\s-]conditioning|ac maintenance)\b/i },
  // "repair my/the/your washing machine" counts as one phrase, since "repair" is the
  // natural way this category gets asked for.
  { slug: 'home-appliance-repair', pattern: /\b(?:(?:repairs?|repairing) (?:my |the |your |our )?)?(?:washing machines?|appliance repairs?)\b/i },
];

const NEAR_ME_PATTERN = /\bnear me\b/i;
const AFFORDABLE_PATTERN = /\b(?:an? )?affordable\b/i;

// Checked in this order so the longest filler phrase is consumed first; a shorter
// pattern with nothing left to match is simply a no-op replace.
const FILLER_PATTERNS = [
  /\bi need someone to\b/i,
  /\bi need\b/i,
  /\bsomeone to\b/i,
];

function wordPattern(word) {
  return new RegExp(`\\b${word}\\b`, 'i');
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// Uses local calendar-day getters, not toISOString(), so "today" matches the
// server's own local date instead of shifting a day near the UTC boundary.
function toIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function findDateWord(text) {
  for (const [word, offset] of Object.entries(DATE_WORD_OFFSETS)) {
    const pattern = wordPattern(word);
    if (pattern.test(text)) return { offset, pattern };
  }
  return null;
}

function findTimeWord(text) {
  for (const [word, time] of Object.entries(TIME_OF_DAY)) {
    const pattern = wordPattern(word);
    if (pattern.test(text)) return { word, time, pattern };
  }
  return null;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function categoryNamePattern(phrase) {
  const words = phrase.trim().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return null;
  const name = words.map(escapeRegex).join('[\\s-]+');
  return new RegExp(`(^|[^\\p{L}\\p{N}])(?:an?\\s+)?${name}(?=$|[^\\p{L}\\p{N}])`, 'iu');
}

function findCategoryPhrase(text, categories) {
  const activeCategories = Array.isArray(categories)
    ? categories.filter((category) => category
      && typeof category.slug === 'string'
      && category.isActive !== false
      && category.is_active !== false)
    : null;

  if (activeCategories) {
    const names = activeCategories.flatMap((category) =>
      [category.name, category.slug].filter((phrase) => typeof phrase === 'string')
        .map((phrase) => ({ slug: category.slug, phrase: phrase.trim() }))
        .filter((entry) => entry.phrase));
    names.sort((left, right) => right.phrase.length - left.phrase.length
      || left.slug.localeCompare(right.slug));
    for (const entry of names) {
      const pattern = categoryNamePattern(entry.phrase);
      if (pattern.test(text)) return { slug: entry.slug, pattern };
    }
  }

  const activeSlugs = activeCategories
    ? new Set(activeCategories.map((category) => category.slug))
    : null;
  for (const category of CATEGORY_ALIASES) {
    if ((!activeSlugs || activeSlugs.has(category.slug)) && category.pattern.test(text)) {
      return category;
    }
  }
  return null;
}

// Deliberately simple rule-based prototype. Recognises:
//   - "today" / "tomorrow" on their own
//   - "this morning" / "this afternoon" / "this evening" as today plus a time
//   - a date word together with a time word, e.g. "tomorrow evening"
//   - active catalogue names/slugs when supplied, plus seeded-category aliases
//   - "near me" (the caller's coordinates decide the rest, in search.service.js)
//   - "affordable" as a hint to sort by price
//   - a few filler phrases: "I need", "I need someone to", "someone to"
// A time word with no date context (no "today"/"tomorrow", no "this") is left
// as ordinary keyword text instead of being turned into an unusable, silent
// availableTime with no matching day.
function parseSearchText(text, now = new Date(), categories) {
  let remaining = text;
  let availableOn;
  let availableTime;
  let categorySlug;
  let nearMe = false;
  let sort;

  const dateMatch = findDateWord(remaining);
  if (dateMatch) {
    availableOn = toIsoDate(addDays(now, dateMatch.offset));
    remaining = remaining.replace(dateMatch.pattern, ' ');
  }

  const timeMatch = findTimeWord(remaining);
  if (timeMatch) {
    const thisTimePattern = new RegExp(`\\bthis\\s+${timeMatch.word}\\b`, 'i');

    if (dateMatch) {
      availableTime = timeMatch.time;
      remaining = remaining.replace(timeMatch.pattern, ' ');
    } else if (thisTimePattern.test(remaining)) {
      availableOn = toIsoDate(now);
      availableTime = timeMatch.time;
      remaining = remaining.replace(thisTimePattern, ' ');
    }
  }

  const categoryMatch = findCategoryPhrase(remaining, categories);
  if (categoryMatch) {
    categorySlug = categoryMatch.slug;
    remaining = remaining.replace(categoryMatch.pattern, ' ');
  }

  if (NEAR_ME_PATTERN.test(remaining)) {
    nearMe = true;
    remaining = remaining.replace(NEAR_ME_PATTERN, ' ');
  }

  if (AFFORDABLE_PATTERN.test(remaining)) {
    sort = 'price_asc';
    remaining = remaining.replace(AFFORDABLE_PATTERN, ' ');
  }

  for (const pattern of FILLER_PATTERNS) {
    remaining = remaining.replace(pattern, ' ');
  }

  return {
    availableOn,
    availableTime,
    categorySlug,
    nearMe,
    sort,
    keywords: remaining.replace(/[.,!?]+/g, ' ').replace(/\s+/g, ' ').trim(),
  };
}

module.exports = { parseSearchText };
