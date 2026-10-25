'use strict';

// Slice B private acquisition contract. These hashes commit values, not authenticity.
const { z } = require('zod');
const { contextSchema, policySlotSchema, instantSchema, basisSchema, scopeSchema,
  analysisResultSchema, unavailableResultSchema } = require('./schemas');
const { digest, canonicalStringify } = require('./primitives');
const obj = shape => z.object(shape).strict();
const uuid = z.string().uuid().refine(v => v === v.toLowerCase());
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
  .refine(v => instantSchema.safeParse(v.slice(0,23)+'Z').success);
const decimal = z.string().max(32).regex(/^-?\d+(?:\.\d+)?$/);
const areaSchema = obj({
  id: uuid, location_id: uuid, radius_km: decimal,
  latitude: decimal.nullable(), longitude: decimal.nullable(),
  visibility: z.literal('public'), owner_is_null: z.literal(true),
  created_at: revision, location_revision: revision, covered: z.boolean(),
});
const rowSchema = obj({
  service_id: uuid, provider_id: uuid, category_id: uuid, provider_user_id: uuid,
  // Invalid monetary strings survive to an explicit rejected-source entry; numbers do not.
  price_minor: z.string().max(64), currency: z.string().max(16).nullable(),
  service_active: z.boolean(), category_active: z.boolean(), account_active: z.boolean(),
  has_provider_role: z.boolean(), provider_operational: z.boolean(),
  verification_status: z.enum(['unverified','pending','verified','rejected','suspended']),
  service_updated_at: instantSchema,
  service_revision: revision, category_revision: revision, provider_revision: revision, account_revision: revision,
  areas: z.array(areaSchema).max(257), area_overflow: z.boolean(),
}).refine(v => v.service_revision.slice(0,23)+'Z' === v.service_updated_at);
const acquisitionSchema = obj({
  acquisition_version: z.literal('pricing-source-read-v1'),
  source_kind: z.enum(['marketplace_schema','offline_synthetic_fixture']),
  rows: z.array(rowSchema).max(257),
});
const querySchema = obj({ context: contextSchema, policy: policySlotSchema });
const bindingSchema = obj({ binding_ref: hash });
// Only an offline fixture provider may return this shape. There is deliberately
// no production metadata-enrichment/attestation interface in this slice.
const syntheticMetadataSchema = obj({
  population: z.literal('synthetic_fixture'), source_record_version: hash,
  basis: basisSchema.nullable(), scope: scopeSchema.nullable(), metadata_binding: hash.nullable(),
  price_verified_at: instantSchema.nullable(), verified_value_digest: hash.nullable(),
});
const receiptSchema = obj({
  receipt_version: z.literal('pricing-acquisition-receipt-v1'),
  kind: z.enum(['assessment_only','complete_cohort','truncated_prefix']),
  context_snapshot: contextSchema, policy_snapshot: policySlotSchema,
  query_version: z.literal('public-listing-cohort-v1'), query_identity: hash.nullable(),
  source_acquired_at: instantSchema.nullable(),
  source_snapshot_digest: hash.nullable(),
  leaves: z.array(obj({service_id: uuid,source_leaf_digest: hash})).max(256),
  membership_digest: hash.nullable(), source_population_attestation: hash.nullable(),
  assessment_stage: z.enum(['policy','context','cohort','statistics']), has_more: z.boolean(),
}).superRefine((v,ctx) => {
  const fail = () => ctx.addIssue({code:'custom',message:'Inconsistent acquisition receipt.'});
  const unrequested=v.kind==='assessment_only';
  if (unrequested) {
    if (v.query_identity!==null || v.source_acquired_at!==null || v.source_snapshot_digest!==null
      || v.membership_digest!==null || v.source_population_attestation!==null || v.leaves.length
      || v.has_more || !['policy','context'].includes(v.assessment_stage)) fail();
  } else {
    if (v.query_identity===null || v.source_acquired_at===null || v.source_snapshot_digest===null
      || v.membership_digest===null || !['cohort','statistics'].includes(v.assessment_stage)
      || v.has_more!==(v.kind==='truncated_prefix') || v.has_more && v.leaves.length!==256
      || v.query_identity!==queryIdentity(v.context_snapshot,v.policy_snapshot)
      || v.membership_digest!==digest({leaves:v.leaves,has_more:v.has_more,
        source_population_attestation:v.source_population_attestation})) fail();
  }
  if (v.leaves.some((leaf,i)=>i>0 && v.leaves[i-1].service_id>=leaf.service_id)
    || v.context_snapshot.environment==='production' && v.source_population_attestation!==null) fail();
});
const outcomeSchema = z.discriminatedUnion('kind',[
  obj({ kind: z.literal('analysis'), result: analysisResultSchema, private_manifest: receiptSchema }),
  obj({ kind: z.literal('unavailable'), result: unavailableResultSchema }),
]);
const QUERY_VERSION = 'public-listing-cohort-v1';
const NORMALIZER_VERSION = 'marketplace-missing-metadata-v1';
class PricingSourceError extends Error {
  constructor(code) { super('Pricing source could not be used.'); this.name = 'PricingSourceError'; this.code = code; }
}
function queryIdentity(context, policy) {
  return digest({ query_version: QUERY_VERSION, normalizer_version: NORMALIZER_VERSION,
    geography_version: 'published_coverage_haversine_v1', context,
    policy_digest: policy.state === 'approved' ? policy.value.policy_digest : null,
    selection: 'exact-category-public-serviceable-id-order-257', area_cap: 256 });
}
function sourceVersion(row) {
  return digest({ version: 'pricing-source-values-v1', row });
}
function assertEligibleRow(row, context) {
  if (row.category_id !== context.categories[0].id || !row.service_active || !row.category_active
    || !row.account_active || !row.has_provider_role || !row.provider_operational
    || ['rejected','suspended'].includes(row.verification_status)
    || context.verified_only && row.verification_status !== 'verified') {
    throw new PricingSourceError('PRICING_SOURCE_INVALID');
  }
  if (row.area_overflow || row.areas.length > 256) throw new PricingSourceError('PRICING_RESOURCE_LIMIT');
  if (new Set(row.areas.map(a => a.id)).size !== row.areas.length) throw new PricingSourceError('PRICING_SOURCE_INVALID');
  const point = context.geography.point;
  let covering = false;
  for (const a of row.areas) {
    const radius = Number(a.radius_km); // Geography only; price_minor never enters Number.
    const lat = a.latitude === null ? null : Number(a.latitude);
    const lon = a.longitude === null ? null : Number(a.longitude);
    if (!Number.isFinite(radius) || radius <= 0 || radius > 99999.99
      || (lat === null) !== (lon === null) || lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90
      || !Number.isFinite(lon) || Math.abs(lon) > 180)) throw new PricingSourceError('PRICING_SOURCE_INVALID');
    const rad = n => n * Math.PI / 180;
    const h = lat === null ? null : Math.sin(rad(lat - Number(point.latitude)) / 2) ** 2
      + Math.cos(rad(Number(point.latitude))) * Math.cos(rad(lat))
      * Math.sin(rad(lon - Number(point.longitude)) / 2) ** 2;
    const covered = h !== null && 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h)))) <= radius;
    if (covered !== a.covered) throw new PricingSourceError('PRICING_SOURCE_INVALID');
    covering ||= covered;
  }
  if (!covering) throw new PricingSourceError('PRICING_SOURCE_INVALID');
}
function validateAcquisition(raw, context, sourceKind) {
  if (!raw || !Array.isArray(raw.rows) || raw.rows.length>257) throw new PricingSourceError('PRICING_SOURCE_INVALID');
  if (raw.rows.some(row=>Array.isArray(row?.areas) && row.areas.length>257)) throw new PricingSourceError('PRICING_RESOURCE_LIMIT');
  const parsed = acquisitionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.source_kind !== sourceKind) throw new PricingSourceError('PRICING_SOURCE_INVALID');
  const unique = new Map();
  for (const row of parsed.data.rows) {
    assertEligibleRow(row, context);
    row.areas.sort((a,b) => a.id.localeCompare(b.id));
    const previous = unique.get(row.service_id);
    if (previous && canonicalStringify(previous) !== canonicalStringify(row)) throw new PricingSourceError('PRICING_SOURCE_INVALID');
    unique.set(row.service_id, row);
  }
  return [...unique.values()].sort((a,b) => a.service_id.localeCompare(b.service_id));
}
// Every asynchronous dependency is raced against a finite deadline. A rejected/late
// promise is consumed. Cancellation is forwarded; the owner must enforce server SQL
// statement/lock timeouts too (a JS timeout cannot terminate arbitrary DB work).
async function boundedCall(operation, { deadline_at, signal, clock }) {
  const remaining = Math.min(5000, Date.parse(deadline_at) - Date.parse(instantSchema.parse(clock())));
  if (signal?.aborted || remaining <= 0) throw new PricingSourceError('PRICING_TIMEOUT');
  let timer, onAbort;
  const cancelled = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new PricingSourceError('PRICING_TIMEOUT')), remaining);
    onAbort = () => reject(new PricingSourceError('PRICING_TIMEOUT'));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const value = await Promise.race([Promise.resolve().then(() => {
      if (signal?.aborted || instantSchema.parse(clock())>=deadline_at) throw new PricingSourceError('PRICING_TIMEOUT');
      return operation();
    }), cancelled]);
    if (signal?.aborted || instantSchema.parse(clock()) >= deadline_at) throw new PricingSourceError('PRICING_TIMEOUT');
    return value;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
module.exports = { acquisitionSchema, rowSchema, querySchema, bindingSchema, syntheticMetadataSchema,
  receiptSchema, outcomeSchema, QUERY_VERSION, NORMALIZER_VERSION,
  PricingSourceError, queryIdentity, sourceVersion, validateAcquisition, boundedCall };
