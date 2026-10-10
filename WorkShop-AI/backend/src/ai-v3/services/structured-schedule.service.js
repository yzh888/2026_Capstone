const { AppError } = require('../../utils/app-error');

// Only the authenticated structured-input boundary uses this contract. Internal
// tool/evidence timestamps may still use equivalent representations of an instant.
function offsetMatchesTimezone(timestamp, timezone) {
  const encoded = /(Z|([+-])(\d{2}):?(\d{2}))$/.exec(timestamp);
  const instant = Date.parse(timestamp);
  if (!encoded || !Number.isFinite(instant)) return false;
  const requestedSeconds = encoded[1] === 'Z' ? 0
    : (encoded[2] === '-' ? -1 : 1) * (Number(encoded[3]) * 3600 + Number(encoded[4]) * 60);
  try {
    const label = new Intl.DateTimeFormat('en', { timeZone: timezone, timeZoneName: 'longOffset' })
      .formatToParts(instant).find(part => part.type === 'timeZoneName').value;
    const actual = /^GMT(?:([+-])(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(label);
    if (!actual) return false;
    const actualSeconds = actual[1]
      ? (actual[1] === '-' ? -1 : 1) * (Number(actual[2]) * 3600 + Number(actual[3]) * 60 + Number(actual[4] || 0)) : 0;
    return requestedSeconds === actualSeconds;
  } catch { return false; }
}

// Context has already passed the strict input schema. Check the complete bundle
// before any value, confirmation status, source reference or revision is changed.
function requireStructuredSchedule(state, context) {
  const fields = ['starts_at', 'ends_at', 'timezone'];
  const supplied = fields.filter(field => context[field] != null);
  if (!supplied.length) return;
  const existingInterval = state.starts_at != null && state.ends_at != null;
  if ((existingInterval || context.starts_at != null || context.ends_at != null) && supplied.length !== fields.length) {
    throw new AppError(400, 'INVALID_AI_INPUT', 'Supply the complete service schedule bundle.',
      [{ field: 'context', message: 'Supply starts_at, ends_at and an explicit IANA service timezone together.' }]);
  }
  if (supplied.length === fields.length) {
    const invalid = ['starts_at', 'ends_at'].filter(field => !offsetMatchesTimezone(context[field], context.timezone));
    if (invalid.length) {
      throw new AppError(400, 'INVALID_AI_INPUT', 'Invalid service schedule offsets.',
        invalid.map(field => ({ field: 'context.' + field, message: 'Timestamp offset must match the service timezone at that instant.' })));
    }
  }
}

module.exports = { requireStructuredSchedule };
