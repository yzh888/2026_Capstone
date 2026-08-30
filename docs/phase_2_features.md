# WorkShop AI - Phase 2 Feature List

## 1. Purpose

Phase 2 contains valuable capabilities that should not block delivery of the core WorkShop AI MVP. These features depend on validated customer demand, sufficient data, confirmed business rules or additional infrastructure.

## 2. Advanced AI and Recommendation

- Personalised provider recommendation engine.
- Ranking based on distance, price, rating, availability, experience, verification and previous interactions.
- Human-readable explanations for recommendation results.
- Semantic or vector-based service search.
- AI review sentiment analysis.
- Suspicious or fake-review detection.
- Composite provider trust score.
- AI-assisted local price-range estimation.
- Identification of unusually high or low quotations.
- AI customer-support chatbot.
- AI-generated provider service descriptions.
- Demand forecasting by category and location.
- Continuous model evaluation and recommendation audit logs.

**Why deferred:** The current database contains interaction and recommendation logging foundations, but it does not yet contain a recommendation engine, embeddings, trained model or natural-language parser.

## 3. Advanced Provider Operations

- Multiple workers under one provider business account.
- Staff assignment to bookings.
- Shared team calendar.
- Multi-location business management.
- Provider subscription plans.
- Lead-credit or commission management.
- Detailed provider performance analytics.
- Automated credential-expiry reminders.
- Automated identity or licence verification.
- Video portfolio management.
- Provider promotion and sponsored placement.

## 4. Advanced Booking and Pricing

- Instant booking for suitable categories.
- Explicit fixed, hourly, starting-from and quote-only pricing types.
- Recurring service bookings.
- Bundled services.
- Dynamic pricing based on demand and time.
- Automatic travel fees.
- External calendar synchronisation.
- Advanced scheduling and conflict detection.
- Structured rescheduling workflow.
- Cancellation fees.
- Dispute and refund workflow.

The MVP should remain quotation-first until category-specific pricing and booking rules are confirmed.

## 5. Advanced Communication and Notifications

- WebSocket-based real-time messaging.
- Typing indicators and online presence.
- Image, video and document attachments.
- Push notifications.
- SMS and email notifications.
- Voice or video calls.
- Automated appointment reminders.
- Message translation between Turkish and other languages.
- Customer reference-request workflow.

## 6. Commercial and Growth Features

- Full Iyzico, PayTR or Stripe integration.
- Provider payouts.
- Platform commissions.
- Refund and cancellation settlement.
- Promotional codes and campaigns.
- Loyalty and referral programmes.
- Search-engine optimisation.
- Marketing-platform integrations.
- Advanced business and financial reporting.
- Customer and provider acquisition analytics.
- Multi-language and multi-country expansion.

## 7. Phase Allocation Summary

| Area | MVP | Phase 2 |
| --- | --- | --- |
| Categories | Six initial top-level categories | Wider category catalogue |
| Search | Category, location and filter search | Semantic and personalised search |
| AI | Natural-language service classification | Recommendation, pricing and trust AI |
| Provider model | One account per individual or small business | Multi-worker business accounts |
| Pricing | Reference price plus quotation | Fixed, hourly and dynamic pricing |
| Booking | Quotation-first booking | Instant and recurring booking |
| Messaging | Persistent REST messaging | Real-time multimedia messaging |
| Verification | Manual administrator review | Automated identity/licence verification |
| Payments | Mock lifecycle or limited demonstration | Full gateway, payouts, refunds and commissions |
| Analytics | Basic operational counts | Financial, growth and provider analytics |

## 8. Phase 2 Entry Criteria

A Phase 2 feature should begin only when:

- The related MVP workflow is stable and tested.
- The client confirms that the feature provides sufficient user or business value.
- Required data and external services are available.
- Privacy, security and regulatory implications are understood.
- The team defines measurable acceptance criteria.
- The feature does not jeopardise the delivery of the complete MVP journey.

