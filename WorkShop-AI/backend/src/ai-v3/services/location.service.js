const { createHmac, timingSafeEqual } = require('node:crypto');
const { requestHash } = require('../orchestration/conversation-state');
const { AppError } = require('../../utils/app-error');
function normalizePlaceLabel(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function explicitPlaceLabels(message, quote) {
  const clean = value => value.trim().replace(/[.!?]+$/u, '').trim();
  const statement = clean(quote);
  if (!message.split(/[.!?\n;]+/u).some(clause => clean(clause) === statement)) return null;
  const english = statement.match(/^(?:I(?:'m| am)|We(?:'re| are)) (?:in|located in|based in) (.+)$/iu);
  const turkish = statement.match(/^(.+?)(?:'|’)?(?:deyim|dayım|dayim)$/iu);
  const label = english?.[1] || turkish?.[1];
  if (!label) return null;
  const labels = label.split(',').map(normalizePlaceLabel);
  return labels.length <= 3 && labels.every(Boolean) ? labels : null;
}
function createLocationService({ secret, now = () => Date.now() } = {}) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Explicit dedicated reference secret must contain exactly 32 bytes.');
  secret = Buffer.from(secret);
  const sign = (s) => createHmac('sha256', secret).update(s).digest('hex');
  const fail = () => { throw new AppError(400, 'INVALID_REFERENCE', 'Invalid or expired server reference.'); };
  function verified(body, signature) {
    if (!/^[a-f0-9]{64}$/.test(signature || '') || !timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(body), 'hex'))) fail();
  }
  return Object.freeze({
    issueLocation(id, scope) { const body = 'loc:' + id; return body + ':' + sign(body + ':' + scope.conversation_id); },
    issuePoint(point, scope) {
      if (!Number.isFinite(point.latitude) || Math.abs(point.latitude) > 90 || !Number.isFinite(point.longitude) || Math.abs(point.longitude) > 180) fail();
      const body = 'point:' + point.latitude + ':' + point.longitude;
      return body + ':' + sign(body + ':' + scope.conversation_id);
    },
    async resolveReference(ref, scope, catalog, client) {
      const parts = ref.split(':');
      if (parts[0] === 'point') {
        if (parts.length !== 4) fail();
        verified(parts.slice(0, 3).join(':') + ':' + scope.conversation_id, parts[3]);
        const latitude = Number(parts[1]), longitude = Number(parts[2]);
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) fail();
        return { ref, source: 'user_selected_coordinates', precision: 'user_point', source_id: null,
          latitude, longitude, country_code: null, city: null, district: null, source_updated_at: null };
      }
      if (parts.length !== 3 || parts[0] !== 'loc' || !/^[a-f0-9-]{36}$/i.test(parts[1])) fail();
      verified(parts.slice(0, 2).join(':') + ':' + scope.conversation_id, parts[2]);
      const row = await catalog.location(parts[1], scope.user_id, client);
      if (!row || row.latitude === null || row.longitude === null) fail();
      return { ref, source: 'database_location', precision: 'area_centre', source_id: row.id,
        latitude: Number(row.latitude), longitude: Number(row.longitude), country_code: row.country_code,
        city: row.city, district: row.district, source_updated_at: row.updated_at.toISOString() };
    },
    issueCursor(last, context, lifetime = 300000) {
      const body = Buffer.from(JSON.stringify({ last, context: requestHash(context), expires: now() + lifetime })).toString('base64url');
      return body + '.' + sign(body);
    },
    readCursor(cursor, context) {
      if (cursor === null) return null;
      const parts = cursor.split('.');
      if (parts.length !== 2) fail();
      verified(parts[0], parts[1]);
      let value;
      try { value = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); } catch { fail(); }
      if (!value || value.context !== requestHash(context) || !Number.isFinite(value.expires) || value.expires <= now()
        || !Array.isArray(value.last) || value.last.some(id => !/^[a-f0-9-]{36}$/i.test(id))) fail();
      return value.last;
    },
  });
}
module.exports = { createLocationService, normalizePlaceLabel, explicitPlaceLabels };
