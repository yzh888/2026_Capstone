// TEST ONLY. Real fetch + original Backend source, no mocked HTTP transport.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { requestReviewAnalysis } = require(process.env.REVIEW_HTTP_CLIENT_SOURCE);
const { parseAnalysisResponse } = require(process.env.REVIEW_HTTP_VALIDATOR_SOURCE);
const base = process.env.REVIEW_HTTP_TEST_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const marker = 'HTTP_SYNTHETIC_REVIEW_PRIVATE_CASE_';
const secret = 'HTTP_SYNTHETIC_EXCEPTION_PRIVATE_SENTINEL';
const modelVersion = 'review-risk-v1.1/synthetic-http-only-v1';
const fields = ['contractVersion', 'reviewId', 'sentiment', 'sentimentScore', 'complaints',
  'strengths', 'fakeRiskScore', 'suspicious', 'suspiciousReasons', 'modelVersion'].sort();
const cases = [];
let clientCalls = 0;
let diagnosticPosts = 0;

function input(caseId = 0) {
  return {contractVersion: '1.0', reviewId: `5B0A2F3E-8C1D-4E5F-9A6B-${caseId.toString(16).padStart(12, '0').toUpperCase()}`,
    reviewText: marker + caseId,
    ratings: {overall: 5, serviceQuality: 4, communication: 3, priceSatisfaction: 2, punctuality: 1},
    signals: {minutesAfterBookingCompletion: null, reviewerPreviousReviewCount: 0, providerReviewsLast24Hours: 1000}};
}
function url(mode) { return `${base}/${mode}/ai/reviews/analyze`; }
function call(body, mode = 'valid', options = {}) {
  clientCalls++;
  return requestReviewAnalysis(body, {serviceUrl: url(mode), timeoutMs: 10000, ...options});
}
function accept(body, sent) {
  assert.deepEqual(Object.keys(body).sort(), fields);
  assert.deepEqual(parseAnalysisResponse(body, sent.reviewId), body);
  assert.equal(body.contractVersion, '1.0');
  assert.equal(body.reviewId, sent.reviewId);
  assert(['positive', 'negative', 'neutral', 'mixed'].includes(body.sentiment));
  for (const key of ['sentimentScore', 'fakeRiskScore']) {
    assert.equal(typeof body[key], 'number');
    assert(Number.isFinite(body[key]) && body[key] >= 0 && body[key] <= 1);
  }
  assert(Array.isArray(body.complaints) && Array.isArray(body.strengths));
  assert.equal(body.fakeRiskScore, 0);
  assert.equal(body.suspicious, false);
  assert.deepEqual(body.suspiciousReasons, []);
}
async function raw(mode, body, expectedStatus, expectedCode, retryable, rawBody = false) {
  diagnosticPosts++;
  const response = await fetch(url(mode), {method: 'POST',
    headers: {'Content-Type': 'application/json'}, body: rawBody ? body : JSON.stringify(body)});
  assert.equal(response.status, expectedStatus);
  const text = await response.text();
  assert(!text.includes(marker) && !text.includes(secret));
  assert.deepEqual(JSON.parse(text), {code: expectedCode, retryable});
  assert.equal(response.headers.get('retry-after'), retryable ? '30' : null);
}
async function rejects(body, mode, code, retryable, options = {}) {
  await assert.rejects(call(body, mode, options), error => {
    assert.equal(error.code, code);
    assert.equal(error.retryable, retryable);
    assert(!error.message.includes(marker) && !error.message.includes(secret));
    if (code === 'SERVICE_UNAVAILABLE') assert.equal(error.retryAfterMs, 30000);
    return true;
  });
}
async function state() { return (await fetch(`${base}/__test/state`)).json(); }
async function until(predicate, ms = 2500) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await state();
    if (predicate(value)) return value;
    await delay(10);
  }
  throw new Error('Synthetic test condition timed out');
}
async function verify(name, fn) {
  try { await fn(); cases.push({name, passed: true}); }
  catch (error) { cases.push({name, passed: false, errorType: error.name}); }
}

(async () => {
  await verify('four sentiments, confidence boundaries, exact ten fields and validator', async () => {
    for (let i = 0; i < 4; i++) {
      const sent = input(i), result = await call(sent);
      accept(result, sent);
      assert.equal(result.sentiment, ['positive', 'negative', 'neutral', 'mixed'][i]);
      assert.equal(result.sentimentScore, [0, 1, 0.123456789, 0.5][i]);
      assert.deepEqual(result.complaints, i % 2 === 0 ? [] : [`synthetic-complaint-${i}`]);
      assert.deepEqual(result.strengths, [`synthetic-strength-${i}`]);
      assert.equal(result.modelVersion, modelVersion);
    }
  });
  await verify('UUID spelling, version variants, nil and max preservation', async () => {
    for (const id of [input(10).reviewId, input(10).reviewId.toLowerCase(),
      '00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      '5b0a2f3e-8c1d-7e5f-9a6b-000000000010', '5b0a2f3e-8c1d-8e5f-9a6b-000000000010']) {
      const sent = {...input(10), reviewId: id}; accept(await call(sent), sent);
    }
  });
  await verify('UTF-16 label and NLP version boundaries over real HTTP', async () => {
    const sent = input(99), result = await call(sent);
    accept(result, sent);
    assert.equal(result.complaints.length, 20);
    assert.equal(result.complaints[0].length, 100);
    assert.equal(result.strengths[0].length, 100);
    assert.equal(result.modelVersion, 'review-risk-v1.1/' + '😀'.repeat(40));
  });
  await verify('popular provider volume never changes the zero-risk baseline', async () => {
    for (const count of [0, 20, 100, Number.MAX_SAFE_INTEGER]) {
      const sent = input(20); sent.signals.providerReviewsLast24Hours = count;
      accept(await call(sent), sent);
    }
  });
  await verify('invalid inputs yield 422 and terminal Backend REQUEST_REJECTED', async () => {
    const variants = [body => {delete body.reviewId;}, body => {body.contractVersion = '1.1';},
      body => {body.extra = secret;}, body => {body.ratings.overall = true;},
      body => {body.ratings.communication = 5.5;}, body => {body.signals.providerReviewsLast24Hours = -1;},
      body => {body.signals.minutesAfterBookingCompletion = 0;}, body => {body.reviewText = ''; }];
    const before = (await state()).valid.started;
    for (const change of variants) {
      const body = input(30); change(body);
      await raw('valid', body, 422, 'INVALID_CONTRACT_REQUEST', false);
      await rejects(body, 'valid', 'REQUEST_REJECTED', false);
    }
    assert.equal((await state()).valid.started, before);
  });
  await verify('malformed JSON, duplicate keys and nonfinite constants rejected on wire', async () => {
    for (const text of ['{bad-json', '{"x":NaN}', '{"x":1,"x":2}']) {
      await raw('valid', text, 422, 'INVALID_CONTRACT_REQUEST', false, true);
    }
  });
  await verify('missing NLP gives 503 and real client Retry-After 30000ms', async () => {
    await raw('missing', input(40), 503, 'NLP_UNAVAILABLE', true);
    await rejects(input(40), 'missing', 'SERVICE_UNAVAILABLE', true);
  });
  await verify('sensitive NLP exceptions are sanitized retryable 503', async () => {
    await raw('exception', input(41), 503, 'ANALYSIS_UNAVAILABLE', true);
    await rejects(input(41), 'exception', 'SERVICE_UNAVAILABLE', true);
  });
  await verify('invalid constructed NLP result is sanitized retryable 502', async () => {
    await raw('invalid', input(42), 502, 'INVALID_NLP_OUTPUT', true);
    await rejects(input(42), 'invalid', 'SERVICE_UNAVAILABLE', true);
  });
  await verify('service deadline gives 504 and cancels NLP', async () => {
    const before = (await state()).timeout.cancelled;
    await raw('timeout', input(43), 504, 'ANALYSIS_TIMEOUT', true);
    await rejects(input(43), 'timeout', 'SERVICE_UNAVAILABLE', true);
    await until(s => s.timeout.cancelled === before + 2 && s.timeout.active === 0);
  });
  await verify('Backend HTTP timeout yields retryable TIMEOUT with eventual service cleanup', async () => {
    const before = (await state()).client;
    await rejects(input(44), 'client', 'TIMEOUT', true, {timeoutMs: 200});
    await until(s => s.client.cancelled === before.cancelled + 1 && s.client.active === 0);
  });
  await verify('in-flight AbortSignal yields CANCELLED; inspect actual server cancellation timing', async () => {
    const before = (await state()).client;
    const controller = new AbortController();
    const pending = rejects(input(45), 'client', 'CANCELLED', true,
      {timeoutMs: 3000, signal: controller.signal});
    await until(s => s.client.started === before.started + 1);
    const abortedAt = Date.now(); controller.abort(); await pending;
    const immediately = await state();
    const cancelledImmediately = immediately.client.cancelled > before.cancelled;
    await until(s => s.client.cancelled === before.cancelled + 1 && s.client.active === 0);
    cases.push({name: 'cancellation observation', observationOnly: true,
      cancelledImmediately, cleanupAfterAbortMs: Date.now() - abortedAt});
  });
  await verify('already-aborted signal sends no review to the NLP adapter', async () => {
    const before = (await state()).valid.started;
    const controller = new AbortController(); controller.abort();
    await rejects(input(46), 'valid', 'CANCELLED', true, {signal: controller.signal});
    await delay(30);
    assert.equal((await state()).valid.started, before);
  });
  await verify('twelve concurrent requests preserve independent IDs and NLP outputs', async () => {
    const payloads = Array.from({length: 12}, (_, i) => input(100 + i));
    const results = await Promise.all(payloads.map(body => call(body)));
    for (let i = 0; i < payloads.length; i++) {
      accept(results[i], payloads[i]);
      assert.deepEqual(results[i].strengths, [`synthetic-strength-${100 + i}`]);
      assert.equal(results[i].sentiment, ['positive', 'negative', 'neutral', 'mixed'][(100 + i) % 4]);
      assert.equal(results[i].modelVersion, modelVersion);
    }
    assert((await state()).valid.peak > 1);
  });
  await verify('service remains healthy after error, timeout and cancellation tests', async () => {
    const sent = input(50); accept(await call(sent), sent);
    const stats = await state();
    for (const value of Object.values(stats)) assert.equal(value.active, 0);
  });
  const checked = cases.filter(c => !c.observationOnly);
  const result = {passed: checked.filter(c => c.passed).length,
    failed: checked.filter(c => !c.passed).length, clientCalls, diagnosticPosts, cases};
  process.stdout.write(JSON.stringify(result));
  process.exitCode = result.failed ? 1 : 0;
})().catch(error => {
  // Test reporting also avoids dumping review inputs/exception messages.
  process.stdout.write(JSON.stringify({fatal: error.name})); process.exitCode = 1;
});
