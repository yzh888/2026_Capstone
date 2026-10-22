'use strict';

// Test-only fixture construction; never a runtime source or an approval mechanism.
const fixture = require('./fixtures/synthetic-v1a.json');
const { digest, contextDigest, policyDigest, priceValueDigest } = require('../../src/pricing/primitives');
const clone = value => structuredClone(value);
const uuid = n => '00000000-0000-4000-8000-' + n.toString(16).padStart(12, '0');
function seal(input) {
  input.context.context_hash = contextDigest(input.context);
  if (input.policy.state === 'approved') input.policy.value.policy_digest = policyDigest(input.policy.value);
  return input;
}
function attest(observation) {
  observation.provenance.verified_value_digest = priceValueDigest(observation);
  return observation;
}
function base() { return clone(fixture.input); }
function noBatch(input) {
  Object.assign(input.batch, {
    state: 'not_requested', acquired_at: null, query_identity: null, candidates: [],
    has_more: false, known_geography_exclusions: null, snapshot_digest: null,
  });
  return input;
}
function withGroups(groups) {
  const input = base(), template = clone(input.batch.candidates[0].observation);
  let service = 0;
  input.batch.candidates = groups.flatMap((values, provider) => values.map(amount => {
    const observation = clone(template);
    observation.service_id = uuid(1000 + service);
    observation.provider_id = uuid(2000 + provider);
    observation.amount_minor = amount;
    observation.coverage.matching_area_ids = [uuid(3000 + service)];
    observation.coverage.source_versions_digest = digest('synthetic-area-' + service);
    observation.provenance.source_record_version = digest('synthetic-service-' + service++);
    return { kind: 'normalized', observation: attest(observation) };
  }));
  return seal(input);
}
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
function objectPaths(value, prefix = []) {
  if (!value || typeof value !== 'object') return [];
  const own = Array.isArray(value) ? [] : [prefix];
  return own.concat(Object.entries(value).flatMap(([k, v]) => objectPaths(v, prefix.concat(k))));
}
function at(value, path) { return path.reduce((parent, key) => parent[key], value); }
module.exports = { fixture, clone, uuid, seal, attest, base, noBatch, withGroups, deepFreeze, objectPaths, at };

