'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const manifest = require('./pricing-offline-suites.cjs');
const wrapper = fs.readFileSync(path.join(__dirname, 'pricing-default-guard.setup.cjs'), 'utf8');
const testPath = name => path.resolve(__dirname, name);
function loadGuard(name, env = {NODE_ENV:'test'}, missing = false) {
  const imports = [];
  const run = () => vm.runInNewContext(wrapper, {
    expect: {getState: () => ({testPath:name})}, process: {env},
    require(id) {
      if (id === './pricing-offline-suites.cjs') return manifest;
      imports.push(id);
      if (missing) throw Error('MODULE_NOT_FOUND: guard');
      return {};
    },
  });
  return {imports, run};
}
test('default guard runs for every exact Pricing candidate before any test import', () => {
  for (const p of [...manifest.pricing, ...manifest.characterization]) {
    const f = loadGuard(path.resolve(__dirname, '../..', p)); f.run();
    expect(f.imports).toEqual(['./v3-offline.setup.js']);
  }
});
test('unrelated Backend suite gets no offline mocks or environment requirement', () => {
  const f = loadGuard(path.resolve(__dirname, '../ordinary.test.js'), {NODE_ENV:'production'}); f.run();
  expect(f.imports).toEqual([]);
});
test.each([undefined, 'production', 'development'])('invalid Pricing environment %s fails before imports', NODE_ENV => {
  const f = loadGuard(testPath('analysis.unit.test.js'), {NODE_ENV});
  expect(f.run).toThrow('NODE_ENV=test'); expect(f.imports).toEqual([]);
});
test('missing deny setup fails closed', () => {
  const f = loadGuard(testPath('analysis.unit.test.js'), {NODE_ENV:'test'}, true);
  expect(f.run).toThrow('MODULE_NOT_FOUND');
});
test('missing Jest test identity fails closed', () => {
  expect(loadGuard(undefined).run).toThrow('test identity');
});
test('manifest keeps original 19+6 plus guarded characterization, without SQL or guard modules', () => {
  expect(manifest.pricing).toHaveLength(19); expect(manifest.regressions).toHaveLength(6);
  expect(manifest.characterization).toContain('tests/pricing/package-resolution.unit.test.js');
  expect(new Set([...manifest.pricing, ...manifest.regressions, ...manifest.characterization]).size).toBe(31);
  expect(JSON.stringify(manifest)).not.toMatch(/postgres|[A-Z]:[\\/]/i);
});
test.each(['pg','openai','stripe'])('%s SDK import is denied in actual Jest lifecycle', name => {
  expect(() => require(name)).toThrow('Offline tests forbid');
});
test('database pool and implicit transaction are denied', () => {
  const db = require('../../src/config/database');
  expect(() => db.getPool()).toThrow('forbid database pools');
  expect(() => db.withTransaction()).toThrow('injected transaction');
});
test('environment loading is denied', () => {
  expect(() => require('dotenv').config()).toThrow('environment-file');
});
test('HTTP, sockets, listeners and fetch are denied without performing I/O', () => {
  for (const m of ['node:http','node:https']) {
    expect(() => require(m).request('https://example.invalid')).toThrow('network');
    expect(() => require(m).get('https://example.invalid')).toThrow('network');
  }
  const net = require('node:net');
  expect(() => new net.Socket().connect(1, '127.0.0.1')).toThrow('network');
  expect(() => new net.Server().listen(0)).toThrow('network');
  expect(() => fetch('https://example.invalid')).toThrow('network');
});
