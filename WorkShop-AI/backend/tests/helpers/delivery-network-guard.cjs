'use strict';
// Test-process preload only. Never import this guard from application startup.
const assert = require('node:assert/strict');
const net = require('node:net');
assert.equal(process.env.NODE_ENV, 'test');
assert.match(process.env.DB_NAME || '', /^pricing_product_[a-f0-9]{8}$/);
assert.equal(process.env.DB_NAME, process.env.V3_DELIVERY_DATABASE);
assert.notEqual(process.env.DB_NAME, 'pricing_product_9fc482a1');
assert.equal(process.env.V3_DELIVERY_MARKER, 'pricing-synthetic:' + process.env.DB_NAME.slice(-8));
assert.equal(process.env.DB_HOST, '127.0.0.1');
const forbiddenPorts = new Set([5432, 55432, 55433, 56539, 56843, 3000, 3001, 8000]);
assert(!forbiddenPorts.has(Number(process.env.DB_PORT)));
assert(Number(process.env.DB_PORT) >= 1024);
const local = host => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
// Supertest asks the OS for an ephemeral port. It can coincidentally receive a
// protected port number; allow only a server this test process itself bound to 0.
const ownedHttpPorts = new Set();
const originalListen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const ephemeral = args[0] === 0 || args[0] && typeof args[0] === 'object' && args[0].port === 0;
  if (ephemeral) {
    let port;
    const remember = () => { const address=this.address(); if (address && typeof address==='object') { port=address.port; ownedHttpPorts.add(port); } };
    this.once('listening',remember);
    this.once('close',()=>{ if (port) ownedHttpPorts.delete(port); });
    const value=originalListen.apply(this,args);remember();return value;
  }
  return originalListen.apply(this,args);
};
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0] : args;
  const first = options[0];
  const host = first && typeof first === 'object' ? first.host : typeof options[1] === 'string' ? options[1] : 'localhost';
  const port = first && typeof first === 'object' ? first.port : first;
  if (!local(host || 'localhost') || forbiddenPorts.has(Number(port)) && !ownedHttpPorts.has(Number(port))) throw Error('Delivery tests block external and protected local connections');
  return originalConnect.apply(this, args);
};
const originalFetch = globalThis.fetch;
globalThis.fetch = function (input, ...args) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!local(url.hostname) || forbiddenPorts.has(Number(url.port)) && !ownedHttpPorts.has(Number(url.port))) throw Error('Delivery tests block external and protected local requests');
  return originalFetch.call(this, input, ...args);
};
