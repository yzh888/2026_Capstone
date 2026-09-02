const DATE_WORD_OFFSETS = { today: 0, tomorrow: 1 };

// MVP prototype representative times only — the project docs do not define
// time-of-day boundaries, so these three are just reasonable stand-ins.
const TIME_OF_DAY = { morning: '09:00', afternoon: '14:00', evening: '18:00' };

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

// Deliberately simple rule-based prototype. Recognises:
//   - "today" / "tomorrow" on their own
//   - "this morning" / "this afternoon" / "this evening" as today plus a time
//   - a date word together with a time word, e.g. "tomorrow evening"
// A time word with no date context (no "today"/"tomorrow", no "this") is left
// as ordinary keyword text instead of being turned into an unusable, silent
// availableTime with no matching day.
function parseSearchText(text, now = new Date()) {
  let remaining = text;
  let availableOn;
  let availableTime;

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

  return {
    availableOn,
    availableTime,
    keywords: remaining.replace(/\s+/g, ' ').trim(),
  };
}

module.exports = { parseSearchText };
