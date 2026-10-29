'use strict';
const {pricing, regressions, characterization, assertTestEnvironment} = require('./pricing-offline-suites.cjs');
assertTestEnvironment(process.env);
module.exports = {
  rootDir: require('node:path').resolve(__dirname, '../..'),
  testEnvironment: 'node',
  clearMocks: true,
  testMatch: [...pricing, ...regressions, ...characterization].map(p => '<rootDir>/' + p),
  setupFiles: ['<rootDir>/tests/helpers/field-encryption-env.cjs'],
  setupFilesAfterEnv: ['<rootDir>/tests/pricing/pricing-default-guard.setup.cjs', '<rootDir>/tests/pricing/v3-offline.setup.js'],
};
