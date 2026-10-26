'use strict';
const path = require('node:path');
const pricing = Object.freeze([
  "tests/pricing/analysis.unit.test.js",
  "tests/pricing/d1-admission.unit.test.js",
  "tests/pricing/d1-evidence.unit.test.js",
  "tests/pricing/d1-ledger.unit.test.js",
  "tests/pricing/d1r-evidence.unit.test.js",
  "tests/pricing/d2-grounding.unit.test.js",
  "tests/pricing/d2-renderer.unit.test.js",
  "tests/pricing/d3a-admission.unit.test.js",
  "tests/pricing/d3a-event.unit.test.js",
  "tests/pricing/d3a-feasibility.unit.test.js",
  "tests/pricing/d3a-source-capture.unit.test.js",
  "tests/pricing/d3b2-integration.unit.test.js",
  "tests/pricing/d3b3r-privacy.unit.test.js",
  "tests/pricing/repository-contract.unit.test.js",
  "tests/pricing/schemas.unit.test.js",
  "tests/pricing/service.unit.test.js",
  "tests/pricing/v3-pricing-adapter.unit.test.js",
  "tests/pricing/v3-pricing-legacy.unit.test.js",
  "tests/ai-v3-contextual-history.unit.test.js"
]);
const regressions = Object.freeze([
  "tests/ai-v3-contextual-provenance.unit.test.js",
  "tests/ai-v3-contextual-repair.unit.test.js",
  "tests/ai-v3-description.unit.test.js",
  "tests/ai-v3-location-authority.unit.test.js",
  "tests/ai-v3-need-objective-continuity.unit.test.js",
  "tests/ai-v3-objective-change.unit.test.js"
]);
const characterization = Object.freeze([
  "tests/pricing/package-resolution.unit.test.js",
  "tests/pricing/coordinate-precision.unit.test.js",
  "tests/pricing/offline-runner.unit.test.js",
  "tests/pricing/exact-coordinate.unit.test.js",
  "tests/pricing/pricing-product.unit.test.js",
  "tests/pricing/pricing-functional.unit.test.js"
]);
const root = path.resolve(__dirname, '../..');
const guarded = new Set([...pricing, ...characterization].map(p => path.resolve(root, p)));
function isPricingUnit(testPath) { return typeof testPath === 'string' && guarded.has(path.resolve(testPath)); }
function assertTestEnvironment(env) {
  if (env.NODE_ENV !== 'test') throw new Error('Pricing offline tests require NODE_ENV=test.');
}
module.exports = {pricing, regressions, characterization, isPricingUnit, assertTestEnvironment};
