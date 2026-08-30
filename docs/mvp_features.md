# WorkShop AI - MVP Feature List

## 1. Purpose and Scope

WorkShop AI is a two-sided local-service marketplace designed initially for the Turkish market. It connects customers with trusted local service providers and supports the core journey:

**Identify a need -> Find providers -> Compare options -> Request a quotation -> Communicate -> Book -> Complete service -> Pay -> Review**

The Minimum Viable Product (MVP) must demonstrate this workflow through both a web application and a dedicated cross-platform mobile application. The objective is a functional and testable product, not a complete commercial platform.

## 2. Customer Accounts and Access

- Email and password registration and login.
- Customer, provider and administrator roles.
- JWT-based authentication and role-based access control.
- Customer profile management, including display name, email and phone number.
- Secure access to personal requests, quotations, bookings, messages and payment records.
- Logout and refresh-token support.

**Current alignment:** The existing remote implementation includes users, authentication accounts, roles, JWT authentication, refresh tokens and role-based authorization.

## 3. Provider Accounts and Profiles

- Create or upgrade to a provider account.
- Create and edit a professional provider profile.
- Display provider or business name, profile description, years of experience, profile image, verification status, average rating and review count.
- Add and manage service listings.
- Select service categories.
- Define service areas by city, district and radius.
- Define weekly availability.
- Set a reference or starting price.
- Upload credentials or certificates.
- Upload portfolio images.
- View customer requests, create quotations, manage bookings and communicate with customers.

**Already supported by the current data/API foundation:** provider profiles, services, categories, service areas, availability, basic pricing, verification status, ratings, reviews, requests, quotations, bookings and messages.

**Remaining gaps:** profile image storage, credential/certificate records and uploads, portfolio/media records and a provider-facing dashboard interface.

## 4. Service Discovery

- Browse active service categories.
- Search for providers by category, city or district.
- Filter by category, location, service area, price, rating, availability and verification status.
- View public provider profiles, services, prices, experience, service areas, availability, ratings and reviews.
- Add and remove favourite providers.

### MVP AI Feature - Natural-language Service Classification

A customer can describe a problem in ordinary language, for example:

> I have a leaking pipe and need someone tomorrow morning.

The system converts the request into structured information:

- Category: Plumbing
- Preferred date: Tomorrow
- Preferred time: Morning
- Location: Customer location
- Urgency: Normal or urgent
- Price preference: If stated

When the AI is unavailable or uncertain, the customer must be able to select or correct the category manually.

**Current alignment:** Categories, locations, services, provider service areas, availability and structured requests already have a database/API foundation. Natural-language parsing, distance calculation and the final search interface remain to be implemented.

## 5. Service Requests and Quotations

Customers can create a request containing:

- Original natural-language request.
- Service category and description.
- Location.
- Preferred date and time.
- Budget range and urgency.
- Supporting photos, if feasible within the MVP schedule.

Providers can:

- View suitable requests.
- Ask for clarification through messaging.
- Submit one quotation per request.
- Specify price, currency, proposed date/time, a message and an expiry date.
- Edit or withdraw a pending quotation.

Customers can compare quotations, accept one offer, reject alternatives and proceed to a booking.

**Current alignment:** The existing remote backend implements the request and quotation data models, endpoints, validation, ownership controls and quotation acceptance logic.

## 6. Booking and Availability

- Create a booking from an accepted quotation.
- Store the customer, provider, service, location, appointment time and agreed price.
- Support `pending`, `confirmed`, `in_progress`, `completed` and `cancelled` statuses.
- Enforce valid status transitions according to role.
- Allow providers to publish recurring weekly availability.
- Display upcoming and previous bookings for customers and providers.

**Current alignment:** Booking, accepted-quotation and availability foundations are implemented. Calendar views and advanced conflict detection remain integration work.

## 7. Customer-Provider Communication

- Start a conversation with a provider.
- Link a conversation to a request or booking.
- Send and retrieve text messages.
- Preserve communication history.
- Create in-application notifications for new quotations, accepted quotations, bookings, booking changes, messages and review reminders.

**MVP boundary:** Persistent REST-based messaging is sufficient. WebSockets, typing indicators and online presence are Phase 2 features.

## 8. Reviews, Ratings and Trust

- Allow a customer to review a provider after a completed booking.
- Permit only one review per booking.
- Capture overall rating, service quality, communication quality, price satisfaction, punctuality and written feedback.
- Automatically update provider rating summaries.
- Display provider verification status.
- Keep sensitive verification documents separate from public provider information.

### MVP Provider Verification Workflow

1. Provider creates an account and profile.
2. Provider submits identity information.
3. Provider selects categories and adds services.
4. Provider uploads required credentials where applicable.
5. Provider defines service areas.
6. An administrator reviews the submission.
7. The status becomes `unverified`, `pending`, `verified`, `rejected` or `suspended`.
8. Only approved public information appears on the customer-facing profile.

Manual administrator review is recommended for the MVP because automated identity and licence verification adds substantial integration and compliance risk.

## 9. Payment Foundation

- Store the amount and currency agreed in a booking.
- Create payment records linked to bookings.
- Display payment status and transaction history.
- Demonstrate a controlled mock payment lifecycle if a real gateway cannot be integrated safely within the semester.

**MVP boundary:** The current backend stores mock payment-lifecycle records and does not transfer money. Real payment processing requires confirmed rules for commissions, payouts, cancellation and refunds.

## 10. Administration

- Administrator authentication and authorization.
- Manage users, providers, verification, categories, service listings and complaints.
- Activate or deactivate categories.
- Approve or reject provider verification.
- Suspend inappropriate accounts or services.
- View basic operational counts and activity.

A complete financial and business-intelligence dashboard is not required for the initial MVP.

## 11. Non-functional Requirements

- Responsive web interface and dedicated Android/iOS application.
- Shared backend and database for web and mobile.
- Input validation and consistent API errors.
- Role-based authorization and ownership checks.
- Secure password and token handling.
- HTTPS/SSL in deployed environments.
- Privacy-conscious handling of identity documents and precise addresses.
- Consideration of Turkish KVKK and relevant privacy requirements.
- Functional, API, security, mobile and usability testing.
- Logging, error handling and a database backup plan.
- Clear fallback behaviour for unavailable or uncertain AI results.

## 12. MVP Acceptance Criteria

The MVP is complete when a test customer can register, describe a need, select or confirm a category, find and compare providers, request a quotation, communicate with a provider, accept a quotation, create and complete a booking, view a payment record and submit a review. A provider must be able to maintain their service profile and participate in the same workflow, while an administrator can manage categories and provider verification.

