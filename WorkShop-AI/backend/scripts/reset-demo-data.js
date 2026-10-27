'use strict';
// Wipes ALL marketplace data and loads the demo dataset in scripts/demo-data.
//
//   DEMO_PASSWORD='...' node scripts/reset-demo-data.js --confirm
//
// In Docker (the API image includes this script after a rebuild):
//   docker exec -e DEMO_PASSWORD='...' <api-container> node scripts/reset-demo-data.js --confirm
//
// What it keeps: the schema and migration history (schema_migrations), the
// role table and the Pricing installation identity. What it rebuilds: the
// baseline seed (roles and the six categories, from database/seeds) and two
// one-row Pricing defaults that a migration originally inserted. Everything
// else, including every user account and every AI conversation, is deleted.
//
// Safety: it requires --confirm, refuses NODE_ENV=production, checks that all
// migrations are applied, and runs as one transaction - an error leaves the
// database exactly as it was. Uploaded files of the deleted data stay on disk.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const argon2 = require('argon2');
const { Client } = require('pg');
const { getDatabaseConfig, getDatabaseSchema, getFieldEncryptionConfig } = require('../src/config/env');
const { FIELDS, encryptField } = require('../src/utils/field-encryption');
const { absolutePathFor } = require('../src/config/storage');
const {
  getOrderedSqlFiles,
  migrationDirectory,
  readSqlFile,
  seedDirectory,
} = require('../database/scripts/common');
const data = require('./demo-data/dataset');

// Same parameters as src/services/auth.service.js, so logins verify normally.
const PASSWORD_HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

// Tables that survive the reset. Everything else in the schema is truncated.
const KEEP_TABLES = new Set([
  'schema_migrations',
  'roles',
  'pricing_observation_coverage',
  'pricing_registry_installation',
]);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// Helpers

// Stable UUIDs: the same key always gets the same id, so documentation and
// bookmarks stay valid across resets.
function demoId(key) {
  const hex = crypto.createHash('sha256').update(`workshop-ai-demo:${key}`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function tzOffsetMs(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// Local wall-clock time in a timezone -> UTC instant (handles DST).
function zonedTime(dateString, hour, timeZone) {
  const [year, month, day] = dateString.split('-').map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, 0, 0);
  let instant = guess - tzOffsetMs(new Date(guess), timeZone);
  instant = guess - tzOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

function localDate(instant, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

function addDays(dateString, days) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function weekday(dateString) {
  return new Date(`${dateString}T12:00:00Z`).getUTCDay();
}

const minDate = (...dates) => new Date(Math.min(...dates.map((date) => date.getTime())));
const maxDate = (...dates) => new Date(Math.max(...dates.map((date) => date.getTime())));
const plus = (date, ms) => new Date(date.getTime() + ms);

// Tiny but valid one-page PDF, used as the stored credential document.
function placeholderPdf(lines) {
  const escape = (text) => text.replace(/[\\()]/g, (character) => `\\${character}`).replace(/[^\x20-\x7e]/g, '?');
  const stream = ['BT', '/F1 14 Tf', '72 760 Td', '18 TL',
    ...lines.map((line) => `(${escape(line)}) Tj T*`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

async function insert(client, table, row) {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  await client.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    columns.map((column) => row[column]),
  );
}

// ---------------------------------------------------------------------------
// Plan: every row is computed in memory first, then inserted.

function buildPlan(now, passwordHashes) {
  const plan = {
    users: [], userRoles: [], authAccounts: [], locations: [], providers: [], businessDetails: [],
    serviceAreas: [], availability: [], services: [], credentials: [], files: [], submissions: [],
    snapshots: [], submissionCredentials: [], requests: [], quotes: [], bookings: [], quoteExpiries: [],
    payments: [], reviews: [], conversations: [], messages: [], notifications: [], favorites: [],
    feedback: [], campaigns: [], campaignCategories: [], campaignServices: [],
  };
  const ago = (days) => new Date(now.getTime() - days * DAY);
  const users = new Map();
  const locations = new Map();
  const providers = new Map();
  const services = new Map();

  function notify(userKey, type, title, body, metadata, at) {
    const user = users.get(userKey);
    plan.notifications.push({
      id: demoId(`notification:${plan.notifications.length}`),
      user_id: user.id, type, title, body, metadata,
      // Older notifications have been read; the last few days stay unread.
      read_at: at < ago(3) ? plus(at, 2 * HOUR) : null,
      created_at: at,
    });
  }

  function addUser(person, roles) {
    const user = {
      key: person.key, id: demoId(`user:${person.key}`), name: person.name,
      createdAt: ago(person.createdDaysAgo), market: person.market,
    };
    users.set(person.key, user);
    plan.users.push({
      id: user.id, email: person.email, phone: person.phone ?? null, display_name: person.name,
      account_status: 'active', created_at: user.createdAt, updated_at: user.createdAt,
    });
    for (const role of roles) plan.userRoles.push({ userId: user.id, role, assigned_at: user.createdAt });
    plan.authAccounts.push({
      id: demoId(`auth:${person.key}`), user_id: user.id, provider: 'password',
      password_hash: passwordHashes.get(person.key), created_at: user.createdAt, updated_at: user.createdAt,
    });
    return user;
  }

  // Locations
  for (const location of data.locations) {
    const market = data.markets[location.market];
    const row = {
      id: demoId(`location:${location.key}`), country_code: market.countryCode, city: market.city,
      district: location.district, address: null, latitude: location.latitude, longitude: location.longitude,
      visibility: 'public', created_at: ago(200), updated_at: ago(200),
    };
    locations.set(location.key, row);
    plan.locations.push(row);
  }

  // Accounts
  const adminUser = addUser({ ...data.admin, market: null }, ['admin']);
  for (const customer of data.customers) addUser(customer, ['customer']);

  for (const spec of data.providers) {
    const market = data.markets[spec.market];
    const user = addUser(spec, ['customer', 'provider']);
    const providerId = demoId(`provider:${spec.key}`);
    const createdAt = plus(user.createdAt, 2 * HOUR);
    const detailsAt = plus(createdAt, DAY);
    const provider = { ...spec, id: providerId, userKey: spec.key, createdAt, timezone: market.timezone, currency: market.currency };
    providers.set(spec.key, provider);

    plan.providers.push({
      id: providerId, user_id: user.id, business_name: spec.businessName, profile_description: spec.description,
      experience_years: spec.experienceYears, verification_status: spec.verification, operational_status: 'active',
      created_at: createdAt, updated_at: createdAt,
    });

    const details = spec.details;
    const taxNumber = encryptField(details.taxNumber ?? null, FIELDS.TAX_NUMBER, providerId);
    const mersisNumber = encryptField(details.mersisNumber ?? null, FIELDS.MERSIS_NUMBER, providerId);
    const registeredLocationId = locations.get(details.registeredLocation).id;
    plan.businessDetails.push({
      id: demoId(`business:${spec.key}`), provider_id: providerId, entity_type: details.entityType,
      commercial_status: details.commercialStatus, legal_name: details.legalName, trade_name: details.tradeName ?? null,
      registered_brand_name: null, tax_office: details.taxOffice ?? null, tax_number: taxNumber,
      mersis_number: mersisNumber, kep_address: details.kepAddress ?? null, registered_location_id: registeredLocationId,
      created_at: detailsAt, updated_at: detailsAt,
    });

    for (const [locationKey, radiusKm] of spec.areas) {
      plan.serviceAreas.push({
        id: demoId(`area:${spec.key}:${locationKey}`), provider_id: providerId,
        location_id: locations.get(locationKey).id, radius_km: radiusKm, created_at: detailsAt,
      });
    }

    for (const day of spec.availability.days) {
      plan.availability.push({
        id: demoId(`availability:${spec.key}:${day}`), provider_id: providerId, day_of_week: day,
        start_time: spec.availability.start, end_time: spec.availability.end, timezone: market.timezone,
        is_available: true, created_at: detailsAt, updated_at: detailsAt,
      });
    }

    spec.services.forEach((service, index) => {
      const serviceAt = plus(detailsAt, (index + 1) * HOUR);
      const row = {
        id: demoId(`service:${service.key}`), provider_id: providerId, categorySlug: service.category,
        title: service.title, description: service.description, price_minor: service.priceMinor,
        currency: market.currency, skills: service.skills, status: service.status ?? 'active',
        created_at: serviceAt, updated_at: serviceAt,
      };
      services.set(service.key, { ...row, key: service.key, providerKey: spec.key });
      plan.services.push(row);
    });

    // Verification: credentials, the submission, and its frozen snapshot.
    const submittedAt = plus(detailsAt, DAY);
    const reviewedAt = plus(submittedAt, DAY + 3 * HOUR);
    const verified = spec.verification === 'verified';
    const credentialIds = [];
    spec.credentials.forEach((credential, index) => {
      const id = demoId(`credential:${spec.key}:${index}`);
      const fileName = `demo-${spec.key}-${index + 1}.pdf`;
      const pdf = placeholderPdf([
        'WorkShop AI - DEMO DOCUMENT', 'Not a real certificate.', '',
        credential.name, `Holder: ${details.legalName}`, `Issuer: ${credential.issuer}`, `Number: ${credential.number}`,
      ]);
      const issueDate = addDays(localDate(now, market.timezone), -365 * credential.issuedYearsAgo);
      const expiryDate = credential.expiresInYears === null
        ? null : addDays(localDate(now, market.timezone), 365 * credential.expiresInYears);
      credentialIds.push(id);
      plan.files.push({ storageKey: `private/credential/${fileName}`, content: pdf });
      plan.credentials.push({
        id, provider_id: providerId, category_id: null, credential_type_code: credential.type,
        credential_name: credential.name, issuer: credential.issuer,
        credential_number: encryptField(credential.number, FIELDS.CREDENTIAL_NUMBER, providerId),
        document_storage_key: `private/credential/${fileName}`, issue_date: issueDate, expiry_date: expiryDate,
        verification_status: verified ? 'verified' : 'pending', verified_at: verified ? reviewedAt : null,
        is_public: credential.isPublic, original_filename: `${credential.name}.pdf`, mime_type: 'application/pdf',
        size_bytes: pdf.length, created_at: detailsAt, updated_at: verified ? reviewedAt : detailsAt,
      });
    });

    if (spec.verification === 'verified' || spec.verification === 'pending') {
      const submissionId = demoId(`submission:${spec.key}`);
      const pendingSubmittedAt = ago(2);
      plan.submissions.push({
        id: submissionId, provider_id: providerId, status: verified ? 'verified' : 'pending',
        submitted_at: verified ? submittedAt : pendingSubmittedAt,
        reviewed_by_user_id: verified ? adminUser.id : null, reviewed_at: verified ? reviewedAt : null,
        review_note: verified ? 'Business details and documents checked.' : null, rejection_reason: null,
      });
      plan.snapshots.push({
        submission_id: submissionId, business_name: spec.businessName, profile_description: spec.description,
        experience_years: spec.experienceYears, entity_type: details.entityType,
        commercial_status: details.commercialStatus, legal_name: details.legalName,
        trade_name: details.tradeName ?? null, registered_brand_name: null, tax_office: details.taxOffice ?? null,
        // Same ciphertext as the live row: both are bound to this provider.
        tax_number: taxNumber, mersis_number: mersisNumber, kep_address: details.kepAddress ?? null,
        registered_location_id: registeredLocationId, business_details_created_at: detailsAt,
        business_details_updated_at: detailsAt, captured_at: verified ? submittedAt : pendingSubmittedAt,
      });
      for (const credentialId of credentialIds) {
        plan.submissionCredentials.push({ submission_id: submissionId, provider_id: providerId, credential_id: credentialId });
      }
    }
  }

  // Requests, quotes, bookings, payments, reviews and messages.
  const BOOKED = new Set(['completed', 'in_progress', 'confirmed', 'pending', 'booking_cancelled']);
  for (const spec of data.requests) {
    const customer = users.get(spec.customer);
    const market = data.markets[customer.market];
    const provider = spec.provider ? providers.get(spec.provider) : null;
    const service = spec.service ? services.get(spec.service) : null;
    const quoteService = spec.quoteService === undefined ? service : spec.quoteService;
    const location = locations.get(spec.location);
    const timezone = market.timezone;
    const requestId = demoId(`request:${spec.key}`);
    const booked = BOOKED.has(spec.scenario);

    // Booking window: shift to a day the provider works, away from today.
    let start;
    let end;
    let requestAt;
    if (booked) {
      const step = spec.day < 0 ? -1 : 1;
      let date = addDays(localDate(now, timezone), spec.day);
      while (!provider.availability.days.includes(weekday(date))) date = addDays(date, step);
      start = zonedTime(date, spec.hour, timezone);
      end = plus(start, spec.hours * HOUR);
      requestAt = minDate(plus(start, -5 * DAY), plus(now, -30 * HOUR));
    } else {
      requestAt = maxDate(minDate(ago(spec.createdDaysAgo), plus(now, -3 * HOUR)), ago(spec.createdDaysAgo + 0.5));
      const date = addDays(localDate(now, timezone), spec.preferredDay);
      start = zonedTime(date, 10, timezone);
      end = plus(start, 3 * HOUR);
    }

    const requestStatus = {
      completed: 'booked', in_progress: 'booked', confirmed: 'booked', pending: 'booked', booking_cancelled: 'closed',
      open: 'open', quoted: 'quoted', matched: 'matched', needs_information: 'open', declined: 'closed', cancelled: 'cancelled',
    }[spec.scenario];
    const categorySlug = spec.category ?? service?.categorySlug;
    const responseAt = plus(requestAt, 5 * HOUR);
    plan.requests.push({
      id: requestId, customer_id: customer.id, categorySlug, location_id: location.id,
      raw_query: spec.targeted ? service.title : spec.rawQuery,
      description: spec.targeted ? null : (spec.description ?? null),
      budget_min_minor: spec.budget?.[0] ?? null, budget_max_minor: spec.budget?.[1] ?? null,
      currency: market.currency, preferred_start_at: start, preferred_end_at: end,
      urgency: spec.urgency ?? 'normal', status: requestStatus,
      provider_id: spec.targeted ? provider.id : null, service_id: spec.targeted ? service.id : null,
      provider_response_status: ['needs_information', 'declined'].includes(spec.scenario) ? spec.scenario : 'pending',
      provider_response_note: spec.responseNote ?? null,
      provider_response_reason: spec.responseReason ?? null,
      provider_response_updated_at: ['needs_information', 'declined'].includes(spec.scenario) ? responseAt : null,
      created_at: requestAt, updated_at: requestAt,
    });

    if (spec.scenario === 'needs_information') {
      notify(spec.customer, 'request_information_requested', 'More information requested',
        `${provider.businessName} needs more details about your request.`,
        { requestId, params: { providerName: provider.businessName } }, responseAt);
    }
    if (spec.scenario === 'declined') {
      notify(spec.customer, 'request_declined', 'Request declined',
        `${provider.businessName} cannot take this request.`,
        { requestId, params: { providerName: provider.businessName } }, responseAt);
    }

    // Quote from the provider (none for open/declined/needs_information or a
    // request the customer cancelled before anyone quoted).
    const hasQuote = provider && !['open', 'needs_information', 'declined'].includes(spec.scenario)
      && !(spec.scenario === 'cancelled' && !spec.quoteWithdrawn);
    let quote = null;
    if (hasQuote) {
      const quoteAt = plus(requestAt, 3 * HOUR);
      const amount = spec.quoteAmountMinor ?? quoteService?.price_minor;
      const acceptedAt = plus(quoteAt, 20 * HOUR);
      const quoteStatus = booked || spec.scenario === 'matched' ? 'accepted'
        : spec.scenario === 'quoted' ? 'pending' : 'withdrawn';
      quote = {
        id: demoId(`quote:${spec.key}`), service_request_id: requestId, provider_id: provider.id,
        service_id: quoteService?.id ?? null, amount_minor: amount, currency: market.currency,
        message: spec.quoteMessage ?? null,
        proposed_start_at: spec.targeted ? null : start, proposed_end_at: spec.targeted ? null : end,
        status: quoteStatus,
        expires_at: quoteStatus === 'pending' ? plus(now, 3 * DAY) : plus(quoteAt, 4 * DAY),
        created_at: quoteAt,
        updated_at: quoteStatus === 'pending' ? quoteAt : minDate(acceptedAt, plus(now, -HOUR)),
      };
      plan.quotes.push(quote);
      notify(spec.customer, 'quote_received', 'New quote received',
        'A provider submitted a quote for your service request.',
        { quoteId: quote.id, requestId, params: { providerName: provider.businessName, amountMinor: String(amount), currency: market.currency } },
        quoteAt);
      if (quoteStatus === 'accepted') {
        notify(provider.userKey, 'quote_accepted', 'Quote accepted', 'Your quote was accepted.',
          { quoteId: quote.id, requestId, status: 'accepted', params: { customerName: customer.name } }, quote.updated_at);
      }
      if (quoteStatus === 'withdrawn') {
        notify(spec.customer, 'quote_withdrawn', 'Quote withdrawn', 'A provider withdrew their quote.',
          { quoteId: quote.id, requestId, params: { providerName: provider.businessName } }, plus(quoteAt, DAY));
      }
    }

    let booking = null;
    if (booked) {
      const bookingAt = plus(quote.updated_at, HOUR);
      const confirmedAt = plus(bookingAt, 3 * HOUR);
      const bookingStatus = spec.scenario === 'booking_cancelled' ? 'cancelled' : spec.scenario;
      const cancelledAt = spec.scenario === 'booking_cancelled'
        ? minDate(maxDate(plus(confirmedAt, (spec.paid ? 3 : 1) * HOUR), ago(spec.cancelledDaysAgo)), plus(now, -HOUR))
        : null;
      const lastChange = {
        pending: bookingAt, confirmed: confirmedAt, in_progress: start, completed: end, cancelled: cancelledAt,
      }[bookingStatus];
      booking = {
        id: demoId(`booking:${spec.key}`), customer_id: customer.id, provider_id: provider.id,
        service_id: quote.service_id, service_request_id: requestId, quote_id: quote.id, location_id: location.id,
        starts_at: start, ends_at: end, agreed_price_minor: quote.amount_minor, currency: market.currency,
        status: bookingStatus, created_at: bookingAt, updated_at: lastChange,
      };
      plan.bookings.push(booking);
      if (bookingStatus === 'cancelled') plan.quoteExpiries.push(quote.id);

      const startsAt = { startsAt: start.toISOString() };
      notify(provider.userKey, 'booking_created', 'New booking',
        'A customer created a booking from your accepted quote.',
        { bookingId: booking.id, params: { origin: 'accepted_quote', ...startsAt } }, bookingAt);
      if (bookingStatus !== 'pending') {
        notify(spec.customer, 'booking_confirmed', 'Booking confirmed', 'Your booking was confirmed.',
          { bookingId: booking.id, status: 'confirmed', params: startsAt }, confirmedAt);
      }
      if (bookingStatus === 'completed') {
        notify(spec.customer, 'booking_completed', 'Booking completed', 'Your booking has been marked as completed.',
          { bookingId: booking.id, status: 'completed' }, end);
        // Review and booking reminders are left to the API's reminder job,
        // which deduplicates them; seeding them here would double them up.
      }
      if (bookingStatus === 'cancelled') {
        notify(provider.userKey, 'booking_cancelled', 'Booking cancelled', 'The customer cancelled this booking.',
          { bookingId: booking.id, status: 'cancelled', params: startsAt }, cancelledAt);
      }

      if (spec.paid) {
        const paidAt = plus(confirmedAt, 2 * HOUR);
        const paymentId = demoId(`payment:${spec.key}`);
        plan.payments.push({
          id: paymentId, booking_id: booking.id, payer_id: customer.id, processor: 'stripe',
          // Recorded sandbox payments: these ids do not exist at Stripe.
          external_payment_id: `pi_demo_${spec.key}_${paymentId.slice(0, 8)}`,
          amount_minor: booking.agreed_price_minor, currency: market.currency,
          status: spec.refunded ? 'refunded' : 'succeeded', paid_at: paidAt,
          created_at: plus(paidAt, -10 * 60_000), updated_at: spec.refunded ? cancelledAt : paidAt,
        });
        const amount = { amountMinor: String(booking.agreed_price_minor), currency: market.currency };
        notify(spec.customer, 'payment_succeeded', 'Payment successful', 'Your payment was received.',
          { bookingId: booking.id, paymentId, params: amount }, paidAt);
        if (spec.refunded) {
          notify(spec.customer, 'payment_refunded', 'Payment refunded', 'A refund was issued to the original card.',
            { bookingId: booking.id, paymentId, params: amount }, plus(cancelledAt, 10 * 60_000));
        }
      }

      if (spec.review) {
        const reviewAt = plus(end, 26 * HOUR);
        plan.reviews.push({
          id: demoId(`review:${spec.key}`), booking_id: booking.id, customer_id: customer.id, provider_id: provider.id,
          overall_rating: spec.review.overall, review_text: spec.review.text,
          service_quality_rating: spec.review.quality, communication_rating: spec.review.communication,
          price_satisfaction_rating: spec.review.price, punctuality_rating: spec.review.punctuality,
          created_at: reviewAt, updated_at: reviewAt,
        });
      }
    }

    if (spec.conversation) {
      const conversationId = demoId(`conversation:${spec.key}`);
      const firstAt = plus(requestAt, booked ? 5 * HOUR : 6 * HOUR);
      const lastMessageAt = minDate(booked ? plus(start, -2 * HOUR) : plus(now, -HOUR), plus(now, -HOUR));
      // In-progress/completed chats continue on the job day.
      const lastAt = ['in_progress', 'completed'].includes(spec.scenario) ? minDate(end, plus(now, -HOUR)) : lastMessageAt;
      const gap = (lastAt.getTime() - firstAt.getTime()) / Math.max(spec.conversation.length - 1, 1);
      plan.conversations.push({
        id: conversationId, customer_id: customer.id, provider_id: provider.id, service_request_id: requestId,
        booking_id: booking?.id ?? null, created_at: firstAt, updated_at: lastAt,
      });
      spec.conversation.forEach(([from, body], index) => {
        const sentAt = new Date(firstAt.getTime() + gap * index);
        const sender = from === 'customer' ? customer : users.get(provider.userKey);
        const isLast = index === spec.conversation.length - 1;
        plan.messages.push({
          id: demoId(`message:${spec.key}:${index}`), conversation_id: conversationId, sender_id: sender.id,
          body, sent_at: sentAt, read_at: isLast && sentAt > ago(2) ? null : plus(sentAt, 15 * 60_000),
        });
        if (isLast) {
          const recipientKey = from === 'customer' ? provider.userKey : spec.customer;
          notify(recipientKey, 'message_received', 'New message', 'You received a new marketplace message.',
            { conversationId, params: { senderName: from === 'customer' ? customer.name : provider.businessName } }, sentAt);
        }
      });
    }
  }

  data.favorites.forEach(([customerKey, providerKey], index) => {
    plan.favorites.push({
      id: demoId(`favorite:${customerKey}:${providerKey}`), customer_id: users.get(customerKey).id,
      provider_id: providers.get(providerKey).id, created_at: ago(30 - index),
    });
  });

  for (const item of data.feedback) {
    const createdAt = ago(item.createdDaysAgo);
    plan.feedback.push({
      id: demoId(`feedback:${item.subject}`), user_id: users.get(item.user).id, type: item.type,
      subject: item.subject, description: item.description, status: item.status,
      admin_response: item.adminResponse ?? null, handled_by: item.status === 'pending' ? null : adminUser.id,
      created_at: createdAt, updated_at: item.status === 'pending' ? createdAt : plus(createdAt, DAY),
    });
  }

  for (const campaign of data.campaigns) {
    const id = demoId(`campaign:${campaign.key}`);
    plan.campaigns.push({
      id, title: campaign.title, description: campaign.description, target_type: campaign.targetType,
      starts_at: plus(now, campaign.startsInDays * DAY), ends_at: plus(now, campaign.endsInDays * DAY),
      is_published: campaign.published, created_by: adminUser.id, created_at: ago(6), updated_at: ago(6),
    });
    for (const slug of campaign.categories ?? []) plan.campaignCategories.push({ campaign_id: id, categorySlug: slug });
    for (const key of campaign.services ?? []) plan.campaignServices.push({ campaign_id: id, service_id: services.get(key).id });
  }

  return plan;
}

// ---------------------------------------------------------------------------
// Database work

async function assertMigrationsApplied(client) {
  const expected = getOrderedSqlFiles(migrationDirectory).map((file) => file.filename);
  const { rows } = await client.query('SELECT filename FROM schema_migrations');
  const applied = new Set(rows.map((row) => row.filename));
  const missing = expected.filter((filename) => !applied.has(filename));
  if (missing.length) throw new Error(`Run npm run db:migrate first; missing: ${missing.join(', ')}`);
}

async function wipe(client) {
  const { rows } = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename",
  );
  const targets = rows.map((row) => row.tablename).filter((name) => !KEEP_TABLES.has(name));
  // TRUNCATE skips the row-level "append-only" triggers on Pricing history.
  await client.query(`TRUNCATE ${targets.map((name) => `"${name}"`).join(', ')} RESTART IDENTITY CASCADE`);

  // Rebuild what migrations and the baseline seed originally inserted.
  for (const seedFile of getOrderedSqlFiles(seedDirectory).map(readSqlFile)) await client.query(seedFile.sql);
  await client.query('INSERT INTO pricing_registry_deployment (singleton) VALUES (TRUE) ON CONFLICT DO NOTHING');
  // Observation history restarts now, matching the deleted events.
  await client.query('UPDATE pricing_observation_coverage SET started_at = clock_timestamp()');
  return targets.length;
}

async function load(client, plan) {
  const roleIds = Object.fromEntries((await client.query('SELECT code, id FROM roles')).rows.map((row) => [row.code, row.id]));
  const categoryIds = Object.fromEntries((await client.query('SELECT slug, id FROM categories')).rows.map((row) => [row.slug, row.id]));
  const category = (slug) => {
    if (!categoryIds[slug]) throw new Error(`Category ${slug} is missing from the baseline seed.`);
    return categoryIds[slug];
  };
  const strip = ({ categorySlug, ...row }) => (categorySlug === undefined ? row : { ...row, category_id: category(categorySlug) });

  for (const row of plan.users) await insert(client, 'users', row);
  for (const { userId, role, assigned_at } of plan.userRoles) {
    await insert(client, 'user_roles', { user_id: userId, role_id: roleIds[role], assigned_at });
  }
  for (const row of plan.authAccounts) await insert(client, 'auth_accounts', row);
  for (const row of plan.locations) await insert(client, 'locations', row);
  for (const row of plan.providers) await insert(client, 'providers', row);
  for (const row of plan.businessDetails) await insert(client, 'provider_business_details', row);
  for (const row of plan.serviceAreas) await insert(client, 'provider_service_areas', row);
  for (const row of plan.availability) await insert(client, 'availability', row);
  for (const row of plan.services) await insert(client, 'services', strip(row));
  for (const row of plan.credentials) await insert(client, 'provider_credentials', row);
  for (const row of plan.submissions) await insert(client, 'provider_verification_submissions', row);
  for (const row of plan.snapshots) await insert(client, 'provider_verification_snapshots', row);
  for (const row of plan.submissionCredentials) await insert(client, 'provider_verification_submission_credentials', row);
  for (const row of plan.requests) await insert(client, 'service_requests', strip(row));
  for (const row of plan.quotes) await insert(client, 'quotes', row);
  // Bookings are validated against an accepted quote, so they go in first...
  for (const row of plan.bookings) await insert(client, 'bookings', row);
  // ...then quotes of cancelled bookings expire, as the API does on cancel.
  for (const id of plan.quoteExpiries) {
    await client.query("UPDATE quotes SET status = 'expired' WHERE id = $1", [id]);
  }
  for (const row of plan.payments) await insert(client, 'payments', row);
  for (const row of plan.reviews) await insert(client, 'reviews', row);
  for (const row of plan.conversations) await insert(client, 'conversations', row);
  for (const row of plan.messages) await insert(client, 'messages', row);
  for (const row of plan.notifications) await insert(client, 'notifications', row);
  for (const row of plan.favorites) await insert(client, 'favorites', row);
  for (const row of plan.feedback) await insert(client, 'feedback', row);
  for (const row of plan.campaigns) await insert(client, 'campaigns', row);
  for (const { campaign_id, categorySlug } of plan.campaignCategories) {
    await insert(client, 'campaign_categories', { campaign_id, category_id: category(categorySlug) });
  }
  for (const row of plan.campaignServices) await insert(client, 'campaign_services', row);
}

async function summary(client) {
  const tables = [
    'users', 'providers', 'services', 'provider_service_areas', 'availability', 'provider_credentials',
    'provider_verification_submissions', 'service_requests', 'quotes', 'bookings', 'payments', 'reviews',
    'conversations', 'messages', 'notifications', 'favorites', 'feedback', 'campaigns', 'categories', 'locations',
  ];
  const result = {};
  for (const table of tables) {
    result[table] = Number((await client.query(`SELECT COUNT(*) FROM ${table}`)).rows[0].count);
  }
  return result;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (!args.has('--confirm')) {
    throw new Error('This deletes ALL data in the configured database. Re-run with --confirm.');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset a database while NODE_ENV=production.');
  }
  const password = process.env.DEMO_PASSWORD || '';
  if (password.length < 8) throw new Error('Set DEMO_PASSWORD (at least 8 characters) for the demo accounts.');
  getFieldEncryptionConfig(); // fails early without a valid encryption key

  const people = [data.admin, ...data.customers, ...data.providers];
  const passwordHashes = new Map();
  for (const person of people) passwordHashes.set(person.key, await argon2.hash(password, PASSWORD_HASH_OPTIONS));

  const now = new Date();
  const plan = buildPlan(now, passwordHashes);
  const config = getDatabaseConfig();
  console.log(`Target database: ${config.database} on ${config.host}:${config.port} (schema ${getDatabaseSchema()})`);

  const client = new Client(config);
  await client.connect();
  let counts;
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('workshop_ai_demo_reset'))");
    await assertMigrationsApplied(client);
    const wiped = await wipe(client);
    console.log(`Cleared ${wiped} tables.`);
    await load(client, plan);
    counts = await summary(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }

  // Placeholder credential documents, written only after the commit.
  for (const file of plan.files) {
    const target = absolutePathFor(file.storageKey);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }

  console.log('Demo data loaded:');
  console.table(counts);
  console.log('Accounts (all use DEMO_PASSWORD):');
  console.table([
    { role: 'admin', name: data.admin.name, email: data.admin.email },
    ...data.providers.map((p) => ({ role: `provider (${p.market.toUpperCase()}, ${p.verification})`, name: `${p.name} - ${p.businessName}`, email: p.email })),
    ...data.customers.map((c) => ({ role: `customer (${c.market.toUpperCase()})`, name: c.name, email: c.email })),
  ]);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Demo reset failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildPlan, demoId, zonedTime };
