# Member 3 — Provider Persona, Provider Journey and Provider Data Model

## Scope

This deliverable covers the assigned Member 3 responsibilities from the WorkShop AI client roadmap:

- Week 1: Provider Persona
- Week 1: Provider Journey
- Week 2: Provider Data Model

It is aligned with the current WorkShop AI PostgreSQL Database V1 and the current UstaGo interactive prototype. It also identifies the small number of provider-side data gaps that should be completed before the provider-profile feature is treated as complete.

---

## 1. Provider Persona

### 1.1 Primary Persona — Independent Local Service Professional

**Persona name:** Independent Local Professional / Micro-business Provider  
**Typical examples:** electrician, plumber, painter, locksmith, appliance-repair technician, cleaner  
**Market context:** Turkey  
**Primary device:** smartphone  
**Secondary device:** web browser  

### Goals

- Receive suitable local job opportunities.
- Avoid wasting time on requests outside the provider's service area or schedule.
- Understand the customer's need quickly.
- Send a quotation with low effort.
- Convert accepted quotations into appointments.
- Build a trusted online reputation through verified identity, completed work and customer reviews.
- Increase repeat work and reduce dependence on word-of-mouth referrals.

### Behaviours

- Works within selected districts/cities or a practical travel radius.
- Often responds to opportunities from a mobile phone.
- Pricing may be listed as a reference price but the final price can depend on job scope.
- Frequently needs photos, job descriptions, location and requested timing before quoting.
- Reputation and response speed materially affect the chance of winning a job.

### Main pain points

- Irrelevant leads or jobs that are too far away.
- Poorly described customer requests.
- Spending time quoting jobs that do not convert.
- Cancellations and no-shows.
- Strong price competition without enough context about quality or scope.
- Difficulty demonstrating trust when first joining a marketplace.
- Managing services, working hours and appointments manually across messages or calls.

### Key platform needs

- Provider profile and verification status.
- Service/category management.
- Service-area management.
- Availability management.
- Relevant job/opportunity notifications.
- Request detail view.
- Quote creation and editing.
- Messaging.
- Booking management.
- Portfolio and credentials.
- Reviews and reputation history.

### Jobs-to-be-Done

> When I have capacity for more work, help me find suitable nearby customer requests, understand the job quickly, send a competitive quotation, secure the booking, complete the work and build a reputation that helps me win future jobs.

### Why this persona is appropriate for Turkey

Armut, a major Turkish local-services marketplace, routes requests to matched providers rather than simply exposing every request publicly. Its 2026 provider help guidance says matched opportunities are delivered through the provider mobile application and email, and requests may close after roughly four providers submit offers. This supports a provider experience built around mobile notifications, fast evaluation and quick quotation.

Armut also supports both quotation-based and instant-booking service types. For WorkShop AI's MVP, the current project architecture is better aligned with the quotation-first flow because the existing backend already implements Service Request -> Quote -> Booking.

### 1.2 Secondary Persona Variant — Small Service Business

Examples include moving companies, cleaning companies and small renovation businesses.

Additional characteristics:

- May offer multiple services/categories.
- May cover multiple districts.
- Has higher job volume.
- May later require staff assignment and shared scheduling.

**MVP recommendation:** represent the whole business as one provider account. Multi-worker scheduling can remain Phase 2 unless the client explicitly makes it an MVP requirement.

### 1.3 Secondary Persona Variant — Trust-sensitive Provider

Examples include babysitting and elderly-care services.

The same core provider model can be reused, but category-specific onboarding may require stronger identity, qualification, reference or certificate checks. Turkey's MYK framework maintains profession-specific vocational qualification requirements, so WorkShop AI should not assume that every category needs the same credential set.

---

## 2. Provider Journey

### End-to-end journey

**Discover -> Register -> Create Provider Profile -> Add Services -> Set Service Areas -> Set Availability -> Verification -> Profile Active -> Receive Matching Request -> Review Request -> Quote / Clarify -> Customer Accepts -> Booking -> Pre-service Communication -> Perform Service -> Payment -> Review & Reputation -> Repeat**

| Stage | Provider action | Main goal | System/data support | Current status |
|---|---|---|---|---|
| 1. Discover | Learns about provider-side value | Decide to join | Product/UI | Design requirement |
| 2. Register | Creates user account | Enter platform | users, auth_accounts, user_roles | Implemented |
| 3. Create Provider Profile | Adds business/provider information | Become discoverable | providers + users | Implemented |
| 4. Add Services | Adds offered services and categories | Receive relevant work | services, categories | Implemented |
| 5. Set Service Areas | Selects districts/locations and radius | Avoid unsuitable locations | provider_service_areas, locations | Implemented |
| 6. Set Availability | Defines working windows | Match work to schedule | availability | Implemented |
| 7. Verification | Uploads identity/professional evidence | Build trust | providers.verification_status | Partial: status exists; credential records missing |
| 8. Profile Active | Public profile can be shown | Build customer confidence | provider + services + reviews | Partial: portfolio/credentials missing |
| 9. Receive Matching Request | Sees a relevant opportunity | Find new work quickly | service_requests + future matching/notifications | Data foundation implemented |
| 10. Review Request | Reads scope, place, budget and time | Decide whether to quote | service_requests | Implemented |
| 11. Quote / Clarify | Sends price/message/timing | Win work | quotes + conversations/messages | Implemented |
| 12. Customer Accepts | Quote is accepted | Secure job | quote status flow | Implemented |
| 13. Booking | Appointment created | Reserve time | bookings | Implemented |
| 14. Pre-service Communication | Confirms details | Reduce misunderstanding | conversations/messages | Implemented as REST persistence |
| 15. Perform Service | Completes job | Deliver service | booking status | Implemented foundation |
| 16. Payment | Payment lifecycle recorded | Get paid | payments | Mock data lifecycle only |
| 17. Review & Reputation | Receives review | Build trust | reviews + provider rating cache | Implemented |
| 18. Repeat | Updates services/availability and responds to new work | Ongoing supply activity | provider dashboard | Provider-facing UI still needed |

### Provider-side screens that should be handed to UI/UX

1. Provider Sign Up / Role Upgrade
2. Provider Profile Setup
3. Service Management
4. Service Area Management
5. Availability Management
6. Verification / Credential Upload
7. Provider Dashboard
8. Job Opportunity / Request Detail
9. Send / Edit Quote
10. Messages
11. Booking Detail
12. Job Completion
13. Reviews / Reputation
14. Portfolio Management

**Prototype gap:** the current interactive prototype contains a customer-facing `Pro Profile`, quote comparison and booking flow, but it does not yet contain the provider onboarding/dashboard journey. Therefore the journey above should be used as the provider-side UI/UX handoff.

---

## 3. Provider Data Model — Current Database Mapping

The current Database V1 already has a solid normalized provider foundation. It should be treated as the source of truth rather than replacing it with a new disconnected schema.

### 3.1 Current provider-related entities

#### `users`
Shared account identity and contact information.

Relevant fields:

- id
- email
- phone
- display_name
- account_status

#### `providers`
Provider-specific extension of a user account.

Relevant fields:

- id
- user_id
- business_name
- profile_description
- experience_years
- verification_status
- rating_average
- rating_count
- created_at
- updated_at

#### `services`
Provider-specific service listing.

Relevant fields:

- id
- provider_id
- category_id
- title
- description
- price_minor
- currency
- skills
- status

#### `categories`
Service taxonomy used by services and requests.

#### `locations`
Reusable structured location entity.

Relevant fields:

- country_code
- city
- district
- address
- latitude
- longitude

#### `provider_service_areas`
Associates a provider with a location and service radius.

Relevant fields:

- provider_id
- location_id
- radius_km

#### `availability`
Weekly provider availability windows.

Relevant fields:

- provider_id
- day_of_week
- start_time
- end_time
- timezone
- valid_from
- valid_until
- is_available

#### `reviews`
Completed-booking customer reviews and sub-ratings.

Relevant fields:

- provider_id
- overall_rating
- review_text
- service_quality_rating
- communication_rating
- price_satisfaction_rating
- punctuality_rating

### 3.2 Client requirement -> current database mapping

| Client provider requirement | Current implementation | Assessment |
|---|---|---|
| Provider ID | providers.id | Covered |
| Name | users.display_name + providers.business_name | Covered |
| Profile | providers.profile_description + experience_years | Covered |
| Service Category | services.category_id -> categories | Covered |
| Location | locations through provider_service_areas | Covered for MVP/public service location |
| Service Area | provider_service_areas | Covered |
| Pricing | services.price_minor/currency + quotes.amount_minor | Covered at basic MVP level |
| Availability | availability | Covered |
| Rating | providers.rating_average/rating_count | Covered |
| Reviews | reviews | Covered |
| Certificates | No credential/document entity | **Gap** |
| Portfolio | No portfolio/media entity | **Gap** |

### 3.3 Important modelling decisions

#### Provider location vs exact private address

For the MVP, the provider's public location can be represented through `provider_service_areas -> locations`. A separate exact residential address is not necessary unless the client gives a clear business reason. This is consistent with data minimisation: expose the district/service area publicly, not unnecessary precise private location data.

#### Pricing

The current schema supports a provider service list price (`services.price_minor`) and a request-specific final quotation (`quotes.amount_minor`). This is enough for the current quotation-first MVP.

However, the prototype displays a `+` style starting price and the Turkish market includes both quote-based and instant-booking models. Before adding `pricing_type` such as `fixed`, `starting_from`, `hourly` or `quote_only`, the team should confirm the intended MVP pricing/business rules. Do not silently change the existing backend contract yet.

#### Rating fields

`providers.rating_average` and `rating_count` are cached aggregates. `reviews` is the source of review facts. The current database already updates provider ratings from reviews.

#### Prototype statistics

The prototype shows completed jobs, cancellation percentage and on-time percentage. Completed/cancellation metrics can be derived from booking history. "On time" is not currently a direct provider field; the current `punctuality_rating` can support a future derived metric. These should be treated as derived analytics rather than manually editable profile fields.

---

## 4. Minimum Provider Data Extensions Still Needed

The current schema is already much stronger than a simple conceptual Week 2 model. The main missing client-required structures are credentials/certificates and portfolio/media.

### 4.1 `provider_credentials` — proposed

Purpose: store category-relevant provider credentials without placing sensitive verification data directly in the public provider row.

Recommended fields:

- id UUID PK
- provider_id UUID FK -> providers
- category_id UUID FK -> categories, nullable
- credential_type
- credential_name
- issuer
- credential_number, optional and restricted/private
- document_url or secure object reference
- issue_date
- expiry_date
- verification_status
- verified_at
- rejection_reason, admin-only
- is_public
- created_at
- updated_at

This entity is a **data-model requirement**, while the exact verification steps/approval policy remain the responsibility of the member assigned to Provider Verification Workflow.

### 4.2 `provider_portfolio_items` — proposed

Purpose: support the client's requirement that providers upload photos and customers view portfolios.

Recommended fields:

- id UUID PK
- provider_id UUID FK -> providers
- service_id UUID FK -> services, nullable
- media_type
- media_url
- thumbnail_url, optional
- caption
- sort_order
- is_public
- created_at
- updated_at

### 4.3 `providers.profile_image_url` — proposed

A simple URL/object reference is sufficient at the database layer. File storage itself should remain in object storage or another media service rather than PostgreSQL binary columns.

---

## 5. Privacy and Turkish-market constraints

Turkey's KVKK general principles require personal data to be processed for specified legitimate purposes and to be relevant, limited and proportionate. Provider identity documents, credential numbers and exact private addresses should therefore not be mixed into the public profile payload.

Recommended separation:

**Public provider profile**

- display/business name
- profile image
- description
- experience
- services
- public service areas
- availability
- verified badge/status
- public credentials/badges
- portfolio
- ratings/reviews

**Restricted/admin/provider-only data**

- identity documents
- credential document files
- sensitive credential numbers
- admin rejection notes
- precise private address if ever collected
- payment/payout details

---

## 6. Handoff to Other Members

### Category / Service Structure owner

Confirm whether any MVP category requires different credential types. The provider model supports category-specific credentials, but the category owner should define the category structure and rules.

### Provider Verification Workflow owner

Use `provider_credentials` plus `providers.verification_status` as the data foundation. Define:

- required documents by category;
- submission/review steps;
- approval/rejection;
- expiry/re-verification;
- what is public vs admin-only.

### UI/UX owner

Use the Provider Journey and required provider-side screens above. The current prototype already shows the customer-facing provider profile but not the provider operations flow.

### Backend / Database owner

Do **not** replace the existing provider schema. Preserve the tested Database V1 and add only the missing provider profile extensions after team review. A proposal migration is included separately.

### AI / Recommendation owner

The current provider model already exposes the main future recommendation features:

- category
- service area/location
- price
- availability
- rating/reviews
- experience
- verification status
- user interaction history

These align directly with the client's planned provider recommendation direction.

---

## 7. Open decisions to confirm with the client/team

1. Are both individual providers and registered businesses supported in the MVP?
2. Which exact categories are in the MVP?
3. Which categories require mandatory certificates/licences?
4. Is verification manual-admin review for the MVP?
5. Is the public provider location district/service area only, rather than exact address?
6. Is the MVP quotation-first only, or are any categories instant-booking?
7. Does the service list price mean fixed price, starting price, or reference price?
8. Does one provider account represent a whole small business in the MVP?

---

## 8. Sources used for market calibration

- WorkShop AI client 13-Week Project Implementation Plan (provided project document)
- W4 Project Status Checking 1 (group checking document)
- Current Week 3 database documentation and ERD (group repository export)
- Current UstaGo interactive prototype (group prototype export)
- Armut — How it works: https://info.armut.com/nasil-calisir
- Armut provider help — accessing customer requests, updated 22 June 2026: https://armuttr.zendesk.com/hc/tr/articles/28350764956060-Hizmet-arayan-bir-m%C3%BC%C5%9Fteriye-nas%C4%B1l-ula%C5%9Fabilirim-Talep-ilanlar%C4%B1na-nas%C4%B1l-ula%C5%9Fabilirim
- Armut — services using quotation vs instant booking: https://armuttr.zendesk.com/hc/tr/articles/24503997017500-Hangi-servislerde-teklif-alabilirim
- Armut provider guidance — quotation speed: https://armuttr.zendesk.com/hc/tr/articles/28353068182044-Bir-i%C5%9F-f%C4%B1rsat%C4%B1na-teklif-vermek-i%C3%A7in-ne-kadar-s%C3%BCrem-var
- Turkish Personal Data Protection Authority (KVKK), General Principles: https://www.kvkk.gov.tr/Icerik/6606/General-Principles-in-Processing-of-Personal-Data
- Turkish Vocational Qualifications Authority (MYK), vocational qualification legislation: https://myk.gov.tr/tr/page/81

