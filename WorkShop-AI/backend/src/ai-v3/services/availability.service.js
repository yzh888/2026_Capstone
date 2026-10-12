const { AppError } = require('../../utils/app-error');
const day = 86400000;
function merge(intervals) {
  const ordered = intervals.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const result = [];
  for (const value of ordered) {
    const last = result.at(-1);
    if (last && value[0] <= last[1]) last[1] = Math.max(last[1], value[1]);
    else result.push([...value]);
  }
  return result;
}
function subtract(published, busy) {
  let result = published;
  for (const [a, b] of busy) {
    result = result.flatMap(([s, e]) => b <= s || a >= e ? [[s, e]]
      : [...(a > s ? [[s, Math.min(a, e)]] : []), ...(b < e ? [[Math.max(s, b), e]] : [])]);
  }
  return result;
}
function formatter(timezone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
}
function localStamp(format, ms) {
  const p = Object.fromEntries(format.formatToParts(ms).map(v => [v.type, v.value]));
  return Date.parse(p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second + 'Z');
}
function utcEndpoint(date, time, format) {
  const target = Date.parse(date + 'T' + time + 'Z');
  const offsets = new Set();
  // Sample surrounding days and seasons; verify every possible offset by a round trip.
  for (let h = -36; h <= 36; h += 6) {
    const sample = target + h * 3600000;
    offsets.add(localStamp(format, sample) - sample);
  }
  for (const d of [-180, 180]) {
    const sample = target + d * day;
    offsets.add(localStamp(format, sample) - sample);
  }
  const candidates = [...offsets].map(offset => target - offset).filter(ms => localStamp(format, ms) === target);
  return candidates.length === 1 ? candidates[0] : null;
}
function calculateAvailability(rows, busyRows, args) {
  if (rows.length > 64 || busyRows.length > 256) throw new AppError(422, 'FACT_LIMIT_EXCEEDED', 'Schedule or capacity facts exceed safe bounds.');
  const start = Date.parse(args.starts_at), end = Date.parse(args.ends_at);
  let uncertain = rows.length === 0;
  const raw = [];
  for (const row of rows) {
    if (!row.is_available) continue;
    let format;
    try { format = formatter(row.timezone); } catch { uncertain = true; continue; }
    for (let ms = Math.floor(start / day) * day - 2 * day; ms <= end + 2 * day; ms += day) {
      const date = new Date(ms).toISOString().slice(0, 10);
      if (new Date(ms).getUTCDay() !== row.day_of_week
        || (row.valid_from && date < row.valid_from) || (row.valid_until && date > row.valid_until)) continue;
      const a = utcEndpoint(date, row.start_time, format), b = utcEndpoint(date, row.end_time, format);
      if (a === null || b === null) { uncertain = true; continue; }
      if (a < end && b > start) raw.push([Math.max(start, a), Math.min(end, b)]);
    }
  }
  const published = uncertain ? [] : merge(raw);
  const busy = merge(busyRows.map(r => [Math.max(start, Date.parse(r.starts_at)), Math.min(end, Date.parse(r.ends_at))]));
  const free = subtract(published, busy);
  const minutes = (values) => Math.floor(values.reduce((sum, [a, b]) => sum + b - a, 0) / 60000);
  const intervals = (values) => values.map(([a, b]) => ({ start_at: new Date(a).toISOString(), end_at: new Date(b).toISOString() }));
  return { published_intervals: intervals(published), free_published_intervals: intervals(free),
    published_overlap_minutes: minutes(published), free_overlap_minutes: minutes(free),
    status: uncertain ? 'unknown' : minutes(free) > 0 ? 'published_overlap' : 'no_overlap',
    reservation_guaranteed: false, busy_intervals: intervals(busy) };
}
module.exports = { calculateAvailability, merge, subtract, utcEndpoint };
