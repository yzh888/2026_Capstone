const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const fs = require('fs');
const path = require('path');
const { rateLimit } = require('express-rate-limit');
const { serverConfig } = require('./config/env');
const { errorHandler } = require('./middleware/error-handler');
const { notFound } = require('./middleware/not-found');
const { adminAnalyticsRouter } = require('./routes/admin-analytics.routes');
const { adminFinancialRouter } = require('./routes/admin-financial.routes');
const { adminCategoryRouter } = require('./routes/admin-category.routes');
const { adminCustomerRouter } = require('./routes/admin-customer.routes');
const { adminProviderRouter } = require('./routes/admin-provider.routes');
const { adminServiceRouter } = require('./routes/admin-service.routes');
const { authRouter } = require('./routes/auth.routes');
const { adminCampaignRouter, campaignRouter } = require('./routes/campaign.routes');
const { healthRouter } = require('./routes/health.routes');
const { credentialRouter } = require('./routes/credential.routes');
const { adminFeedbackRouter, feedbackRouter } = require('./routes/feedback.routes');
const { recommendationRouter} = require('./routes/recommendation.routes');
const { locationSuggestionRouter } = require('./routes/location-suggestion.routes');

const {
  availabilityRouter,
  categoryRouter,
  locationRouter,
  providerMarketplaceRouter,
  serviceAreaRouter,
  serviceRouter,
} = require('./routes/marketplace.routes');
const { cleanupFailedUploads } = require('./middleware/upload');
const { portfolioRouter } = require('./routes/portfolio.routes');
const { providerAlternativeRouter } = require('./routes/provider-alternative.routes');
const {
  adminProviderVerificationRouter,
  providerVerificationRouter,
} = require('./routes/provider-verification.routes');
const { providerRouter } = require('./routes/provider.routes');
const { requestAttachmentRouter } = require('./routes/request-attachment.routes');
const { reviewAnalysisRouter } = require('./routes/review-analysis.routes');
const { demandForecastRouter } = require('./routes/demand-forecast.routes');
const { aiV3Router } = require('./ai-v3');
const { searchRouter } = require('./routes/search.routes');
const {
  bookingSupportRouter,
  conversationRouter,
  favoriteRouter,
  notificationRouter,
  paymentRouter,
  providerSupportRouter,
} = require('./routes/support.routes');
const { pushDeviceRouter } = require('./routes/push-device.routes');
const { userRouter } = require('./routes/user.routes');
const {
  bookingStripeRouter,
  stripePaymentRouter,
  stripeWebhookHandler,
} = require('./routes/stripe-payment.routes');
const { bookingRouter, quoteRouter, serviceRequestRouter } = require('./routes/workflow.routes');

const { referenceRequestRouter, serviceRequestReferenceRouter } = require('./routes/reference-request.routes');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: serverConfig.corsOrigins,
    credentials: true,
  }),
);
// Stripe webhook needs the raw request body for signature checks, so it is
// registered before the global JSON parser.
app.post('/api/v1/payments/stripe/webhook', ...stripeWebhookHandler);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

if (serverConfig.nodeEnv !== 'production') {
  const spec = YAML.parse(
    fs.readFileSync(path.join(__dirname, '../docs/openapi.yaml'), 'utf8')
  );
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(spec));
}

app.use(
  '/api/v1',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (request) =>
      // The web app, Android emulator and Metro share a single local IP in
      // development. Keep the production quota intact without blocking local
      // navigation while testing.
      serverConfig.nodeEnv !== 'production' ||
      request.path.startsWith(
        '/location-suggestions',
      ),
  }),
);

app.use(cleanupFailedUploads);
app.use('/api/v1/health', healthRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/categories', categoryRouter);
app.use('/api/v1/services', serviceRouter);
app.use('/api/v1/pricing-declarations', require('./routes/pricing-declaration.routes').createPricingDeclarationRouter());
app.use('/api/v1/admin/pricing-registry', require('./routes/pricing-registry.routes').createPricingRegistryRouter());
app.use(
  '/api/v1/location-suggestions',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () =>
      serverConfig.nodeEnv === 'test',
  }),
  locationSuggestionRouter,
);
app.use('/api/v1/locations', locationRouter);
app.use('/api/v1/search', searchRouter);
app.use('/api/v1/campaigns', campaignRouter);
// AI recommend
app.use('/api/v1/recommendations', recommendationRouter);
app.use('/api/v1/ai-v3', aiV3Router);
app.use('/api/v1/ai-demand', demandForecastRouter);

app.use('/api/v1/provider-service-areas', serviceAreaRouter);
app.use('/api/v1/availability', availabilityRouter);
app.use('/api/v1/service-requests', serviceRequestRouter);
app.use('/api/v1/service-requests', requestAttachmentRouter);
app.use('/api/v1/service-requests', serviceRequestReferenceRouter);
app.use('/api/v1/quotes', quoteRouter);
app.use('/api/v1/reference-requests', referenceRequestRouter);
app.use('/api/v1/bookings', bookingRouter);
app.use('/api/v1/bookings', bookingSupportRouter);
app.use('/api/v1/bookings', bookingStripeRouter);
app.use('/api/v1/favorites', favoriteRouter);
app.use('/api/v1/conversations', conversationRouter);
app.use('/api/v1/payments', paymentRouter);
app.use('/api/v1/payments', stripePaymentRouter);
app.use('/api/v1/notifications', notificationRouter);
app.use('/api/v1/push-devices', pushDeviceRouter);
app.use('/api/v1/review-analyses', reviewAnalysisRouter);
app.use('/api/v1/feedback', feedbackRouter);
app.use('/api/v1/admin/analytics', adminAnalyticsRouter);
app.use('/api/v1/admin/financial', adminFinancialRouter);
app.use('/api/v1/admin/campaigns', adminCampaignRouter);
app.use('/api/v1/admin/categories', adminCategoryRouter);
app.use('/api/v1/admin/customers', adminCustomerRouter);
app.use('/api/v1/admin/feedback', adminFeedbackRouter);
app.use('/api/v1/admin/providers', adminProviderRouter);
app.use('/api/v1/admin/services', adminServiceRouter);
app.use(
  '/api/v1/admin/provider-verifications',
  adminProviderVerificationRouter,
);
app.use('/api/v1/providers', providerMarketplaceRouter);
app.use('/api/v1/providers', providerSupportRouter);
app.use('/api/v1/providers', portfolioRouter);
app.use('/api/v1/providers', credentialRouter );
app.use('/api/v1/providers', providerVerificationRouter);
app.use('/api/v1/providers', providerRouter);
app.use('/api/v1/providers', providerAlternativeRouter);


const { UPLOAD_ROOT } = require('./config/storage');
const { recommend } = require('./services/recommendation.service');

app.use('/uploads', express.static(path.join(UPLOAD_ROOT, 'public'), {
  index: false,
  dotfiles: 'ignore',
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  },
}));

if ((serverConfig.nodeEnv || process.env.NODE_ENV) !== 'production') {
  app.use('/api/v1/dev', require('./routes/dev.routes'));
}

app.use(notFound);
app.use(errorHandler);

module.exports = { app };
