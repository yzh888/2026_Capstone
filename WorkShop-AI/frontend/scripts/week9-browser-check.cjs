const { chromium } = require(process.env.WEEK9_PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = process.env.WEEK9_BROWSER_OUTPUT || require('node:path').resolve(__dirname, '../../../week9-browser-artifacts'); fs.mkdirSync(out, { recursive: true });
const provider = { id: 'p', userId: 'provider-user', businessName: 'Workshop Test Provider', profileDescription: 'Browser test fixture', experienceYears: 8, verificationStatus: 'verified', ratingAverage: 4, ratingCount: 1, profileImageUrl: null };
const booking = { id: 'b', customerId: 'c', providerId: 'p', quoteId: 'q', serviceRequestId: 'r', locationId: 'l', startsAt: '2026-10-18T01:00:00Z', endsAt: '2026-10-18T02:00:00Z', agreedPriceMinor: 10000, currency: 'AUD', status: 'completed' };
const base = process.env.WEEK9_BASE_URL || 'http://127.0.0.1:3000';
const pagination = { page: 1, limit: 100, total: 0, totalPages: 1 };
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.WEEK9_BROWSER_EXECUTABLE || undefined });
  const results = [];
  try {
    for (const width of [1440, 390, 320]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
      let saved = null, posts = 0;
      await context.addInitScript(() => sessionStorage.setItem('workshop-ai.auth.tab', JSON.stringify({ accessToken: 'test-only', refreshToken: 'test-only' })));
      await page.route('**/api/v1/**', async route => {
        const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/api/v1', '');
        let body = {}; let status = 200;
        if (path === '/auth/me') body = { user: { id: 'c', displayName: 'Test Customer', email: 'test@example.invalid', roles: ['customer'], accountStatus: 'active' } };
        else if (path === '/bookings/b/reviews') {
          if (req.method() === 'POST') { posts++; saved = { id: 'review', ...req.postDataJSON() }; body = { review: saved }; status = 201; }
          else if (saved) body = { review: saved };
          else { status = 404; body = { error: { code: 'REVIEW_NOT_FOUND', message: 'No review yet' } }; }
        }
        else if (path === '/bookings/b') body = { booking };
        else if (path === '/quotes/q') body = { quote: { id: 'q', providerId: 'p', message: 'Service completed', amountMinor: 10000, currency: 'AUD', status: 'accepted' } };
        else if (path === '/service-requests/r') body = { serviceRequest: { id: 'r', customerId: 'c', rawQuery: 'Completed service', status: 'completed' } };
        else if (path === '/providers/p') body = { provider };
        else if (path === '/providers/p/rating-summary') body = { ratingSummary: { providerId: 'p', reviewCount: saved ? 2 : 1, averages: { overall: 4, serviceQuality: 4, communication: 4, priceSatisfaction: 4, punctuality: 4 }, distribution: { 5: 0, 4: saved ? 2 : 1, 3: 0, 2: 0, 1: 0 } } };
        else if (path === '/providers/p/trust-score') body = { trustScore: { providerId: 'p', score: 64, status: 'provisional', version: 'v1' } };
        else if (path === '/locations') body = { locations: [{ id: 'l', city: 'Sydney', district: 'Burwood' }], pagination };
        else if (path === '/notifications') body = { notifications: [], pagination };
        else if (path === '/payments') body = { payments: [], pagination };
        else if (path.endsWith('/reviews')) body = { reviews: [], pagination };
        else if (path.endsWith('/availability')) body = { availability: [], pagination };
        else if (path.endsWith('/services')) body = { services: [], pagination };
        else if (path.endsWith('/service-areas')) body = { serviceAreas: [], pagination };
        else if (path.endsWith('/credentials')) body = { credentials: [], pagination };
        else if (path.endsWith('/portfolio')) body = { items: [], pagination };
        else { status = 404; body = { error: { code: 'NOT_FOUND', message: path } }; }
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.goto(`${base}/customer/bookings/b`);
      await page.getByRole('button', { name: 'Submit review', exact: true }).waitFor();
      for (const label of ['Overall Rating', 'Quality', 'Communication', 'Price', 'Punctuality']) await page.getByRole('group', { name: label, exact: true }).getByRole('radio', { name: '4 of 5', exact: true }).check();
      await page.getByRole('textbox', { name: 'Review (optional)' }).fill('Browser fixture review');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `Review page overflow at ${width}`);
      await page.screenshot({ path: `${out}/review-${width}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Submit review', exact: true }).click();
      await page.getByText('Review submitted successfully.', { exact: true }).waitFor();
      await page.getByText('Review Count: 2', { exact: true }).waitFor();
      assert.equal(posts, 1); assert.equal(saved.serviceQualityRating, 4);
      await page.reload();
      await page.getByText('This booking has already been reviewed.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Submit review', exact: true }).count(), 0);
      await page.goto(`${base}/providers/p`);
      await page.getByText('Data sufficiency: Provisional', { exact: true }).waitFor();
      await page.getByText('Overall Rating: 4.00 / 5', { exact: true }).waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `Provider page overflow at ${width}`);
      await page.screenshot({ path: `${out}/provider-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      results.push({ width, review: 'passed', summary: 'passed', trust: 'passed', overflow: false, duplicateSubmission: false, pageErrors: errors });
      await context.close();
    }
    fs.writeFileSync(`${out}/results.json`, JSON.stringify({ note: 'Browser tests use intercepted API contract fixtures, not a live backend.', results }, null, 2));
    console.log(JSON.stringify(results));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
