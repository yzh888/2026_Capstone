'use strict';
// Jest initializes expect/testPath before setupFilesAfterEnv; test imports follow it.
const {isPricingUnit, assertTestEnvironment} = require('./pricing-offline-suites.cjs');
const testPath = expect.getState().testPath;
if (typeof testPath !== 'string') throw new Error('Cannot determine guarded test identity.');
if (isPricingUnit(testPath)) {
  assertTestEnvironment(process.env);
  // Missing guard is a module-load failure before the test module can execute.
  require('./v3-offline.setup.js');
}
