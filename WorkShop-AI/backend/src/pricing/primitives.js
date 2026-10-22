'use strict';

// Pure shared contract primitives. No environment, clock, I/O or application imports.
const { createHash } = require('node:crypto');
const MAX_MINOR = 9223372036854775807n;
const MINOR_PATTERN = /^(0|[1-9][0-9]{0,18})$/;

function canonicalStringify(value) {
  return encode(value, new Set());
}
function encode(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isSafeInteger(value) && !Object.is(value, -0)) return String(value);
  if (value && typeof value === 'object' && (ancestors.has(value) || Object.getOwnPropertySymbols(value).length)) {
    throw new TypeError('Use acyclic JSON values without symbol keys.');
  }
  if (Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length !== value.length || keys.some((key, index) => key !== String(index))) throw new TypeError('Non-JSON array.');
    ancestors.add(value);
    const encoded = '[' + value.map(item => encode(item, ancestors)).join(',') + ']';
    ancestors.delete(value);
    return encoded;
  }
  // JSON objects from structuredClone/vm realms need not share this realm's
  // Object.prototype. Accept plain records, not Date/class instances.
  const prototype = value && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (value && Object.prototype.toString.call(value) === '[object Object]'
    && (prototype === null || Object.getPrototypeOf(prototype) === null)) {
    ancestors.add(value);
    const encoded = '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + encode(value[key], ancestors)).join(',') + '}';
    ancestors.delete(value);
    return encoded;
  }
  throw new TypeError('Use canonical JSON values only.');
}
const digest = value => createHash('sha256').update(canonicalStringify(value), 'utf8').digest('hex');
function without(value, key) {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}
const contextDigest = context => digest(without(context, 'context_hash'));
const policyDigest = policy => digest(without(policy, 'policy_digest'));
// This standalone value binding is not a signature or organizational approval.
const priceValueDigest = observation => digest({
  amount_minor: observation.amount_minor, currency: observation.currency,
  basis: observation.basis, scope: observation.scope,
});
function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function rational(numerator, denominator = 1n) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || numerator < 0n || denominator <= 0n) {
    throw new TypeError('Nonnegative BigInt numerator and positive BigInt denominator required.');
  }
  const divisor = gcd(numerator, denominator);
  return { n: numerator / divisor, d: denominator / divisor };
}
function compare(a, b) {
  const difference = a.n * b.d - b.n * a.d;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}
function quantile(values, a, b) {
  if (!Array.isArray(values) || !values.length || values.length > 256
    || !((a === 1n && b === 2n) || ((a === 1n || a === 3n) && b === 4n))) {
    throw new TypeError('Use a nonempty bounded sample and an approved quantile.');
  }
  const sorted = values.map(v => rational(v.n, v.d)).sort(compare);
  const rank = BigInt(sorted.length - 1) * a;
  const j = Number(rank / b); // Bounded array index, never a monetary conversion.
  const r = rank % b, left = sorted[j], right = sorted[Math.min(j + 1, sorted.length - 1)];
  return rational((b - r) * left.n * right.d + r * right.n * left.d, b * left.d * right.d);
}
const median = values => quantile(values, 1n, 2n);
function roundHalfEven(value) {
  const v = rational(value.n, value.d), q = v.n / v.d, r = v.n % v.d;
  return r * 2n < v.d ? q : r * 2n > v.d ? q + 1n : q % 2n === 0n ? q : q + 1n;
}
const serializeRational = value => ({ numerator: value.n.toString(), denominator: value.d.toString() });
function statisticValue(value) {
  return { exact_minor: serializeRational(value), rounded_minor: roundHalfEven(value).toString() };
}
function formatMinor(minor, fractionDigits) {
  if (typeof minor !== 'string' || !MINOR_PATTERN.test(minor) || BigInt(minor) > MAX_MINOR
    || !Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
    throw new TypeError('Use canonical bounded minor units and a supported currency exponent.');
  }
  if (fractionDigits === 0) return minor;
  const padded = minor.padStart(fractionDigits + 1, '0');
  return padded.slice(0, -fractionDigits) + '.' + padded.slice(-fractionDigits);
}

module.exports = {
  MAX_MINOR, MINOR_PATTERN, canonicalStringify, digest, contextDigest, policyDigest,
  priceValueDigest, gcd, rational, compare, median, quantile, roundHalfEven,
  serializeRational, statisticValue, formatMinor,
};

