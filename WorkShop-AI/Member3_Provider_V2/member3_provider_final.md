# Member 3 — Provider Persona, Provider Journey and Provider Data Model (Turkey-localised V2.0)

## Scope

This deliverable covers Member 3 responsibilities in the WorkShop AI client roadmap:

- Week 1: Provider Persona
- Week 1: Provider Journey
- Week 2: Provider Data Model

V2.0 keeps the group's implemented PostgreSQL Database V1 as the current source of truth and adds a **Turkey-localised target model** based on current Turkish marketplace practice and official Turkish address / business infrastructure. Proposed fields are not claimed as already implemented.

## Design rules used in V2.0

1. **Current database first:** existing implemented tables and API behaviour are preserved unless a Turkey-specific gap is identified.
2. **Turkey-specific UI, stable internal codes:** user-facing labels may be Turkish, but SQL/JSON/API identifiers and enum codes should remain stable ASCII `snake_case` values. Example: internal `neighborhood`, UI label `Mahalle`; internal `commercial_status = esnaf`, UI label `Esnaf`.
3. **Public marketplace data and restricted compliance data are separated.** Tax, MERSİS, KEP, exact registered address and credential documents are not public profile fields by default.
4. **Market fact vs design assumption is explicit.** Mobile-first is a product design assumption supported by Turkish digital usage and incumbent marketplace behaviour; it is not presented as a demographic fact about every Turkish tradesperson.
5. **Quotation-first MVP remains compatible with the current backend.** Turkey also has instant-booking examples, but no pricing/booking-mode schema change is forced until the team/client confirms the business rule.

---

# 1. Provider Persona — Turkey-localised

## 1.1 Primary operational persona

**Persona:** Independent Local Service Professional / Micro-business Provider  
**Examples:** electrician, plumber, painter, locksmith, appliance-repair technician, cleaner, mover, renovation professional  
**Market:** Türkiye  
**Provider UX strategy:** mobile-first, web-supported  
**Evidence classification:** market-supported product assumption, not a claim that every provider primarily uses a smartphone

### Goals

- Receive relevant nearby customer opportunities.
- Avoid requests outside the provider's service area, working time or capability.
- Understand scope quickly from description, location, timing and photos.
- Send a quotation quickly with low administrative effort.
- Convert accepted quotations into bookings.
- Build a verified reputation through completed work, ratings, portfolio and professional evidence.
- Reduce dependence on informal word-of-mouth acquisition.

### Pain points

- Irrelevant or geographically unsuitable leads.
- Incomplete customer descriptions.
- Time spent preparing quotations that do not convert.
- Slow response causing loss of opportunity.
- Cancellation/no-show risk.
- Strong price competition without enough quality/scope context.
- Difficulty demonstrating trust when new to the platform.
- Fragmented scheduling and communication across phone calls/messages.

### Turkey-specific evidence behind the persona

- Armut's current provider guidance states that suitable customer requests are sent to matched providers through its mobile applications and email rather than being openly listed. Requests can close after about four providers submit offers. A separate June 2026 Armut help article states that an offer arriving within the first 60 minutes is substantially more likely to be selected than one arriving on the second day. This supports fast-notification and fast-quotation provider UX.
- TÜİK's 2026 Household ICT Usage Survey reports 92.3% Internet usage among people aged 16–74 and 90.0% WhatsApp usage. These are population-level digital-usage facts, not provider-occupation-specific smartphone statistics. Combined with incumbent provider-app behaviour, they support a **mobile-first design assumption**.

### Jobs-to-be-Done

> When I have capacity for more work, help me receive suitable nearby requests, understand the job quickly, send a competitive quotation, secure the booking, complete the service and build a reputation that increases future work.

---

## 1.2 Provider commercial identity in the Turkish market

The V1 persona treated providers mainly as either individuals or businesses. V2.0 uses a more Turkey-native distinction because current Turkish marketplace onboarding differentiates providers by commercial status.

### Recommended internal classification

| Internal code | Turkish UI label | Meaning for WorkShop AI |
|---|---|---|
| `non_merchant` | Tacir/Esnaf Olmayan Hizmet Veren | Individual provider operating outside the `tacir/esnaf` marketplace branch used by incumbent onboarding |
| `esnaf` | Esnaf | Tradesperson/artisan provider |
| `tacir` | Tacir | Merchant/commercial-business provider |

A separate `entity_type` can distinguish `individual` and `legal_entity` where needed. The MVP should not infer legal status from business name alone; the provider declares the type during onboarding and the admin/verification flow validates supporting information.

### Turkey-specific business onboarding data

Current Armut provider terms state that a provider profile may request name/brand/title, contact details, tax office and tax number, plus relevant permit/licence/diploma/service-authorisation/trade-registry/chamber documents and references. The same terms distinguish `tacir/esnaf` providers from providers who are not `tacir/esnaf`:

- `tacir/esnaf`: at least one trade title/business name/registered brand name; KEP address; tax number for `esnaf` or MERSİS number for `tacir`; registered/main address; verified phone information.
- non-`tacir/esnaf`: name and surname; province of residence; main address and verified phone information.

For WorkShop AI, these fields are modelled as **restricted onboarding/verification data**, not as public customer-profile fields.

### Official infrastructure context

- Türkiye's Ministry of Trade describes MERSİS as the central registry system for companies and commercial enterprises. Ministry guidance states that MERSİS numbers are 16-digit unique identifiers for entities registered in the trade registry.
- BTK defines KEP (Kayıtlı Elektronik Posta) as a legally valid and technically secure registered electronic-mail system.

These facts justify reserving `mersis_number` and `kep_address` for applicable business providers without claiming every individual provider must have them.

---

## 1.3 Secondary persona variants

### Small Service Business

Examples: moving company, cleaning company, renovation company, appliance-repair business.

Characteristics:

- may list several services/categories;
- may cover multiple districts/neighbourhoods;
- may have a `tacir` or `esnaf` commercial status depending on the real operator;
- may need business-registration data;
- may later require multi-worker scheduling.

**MVP recommendation:** one provider account can represent the business. Staff assignment remains Phase 2 unless the client explicitly prioritises it.

### Trust-sensitive Personal/Care Provider

Examples: babysitter, elderly-care provider.

The same core provider model is reusable, but onboarding can require category-specific qualifications, identity checks and references. Credential requirements must be data-driven by category rather than assumed universal.

---

# 2. Provider Journey — Turkey-localised V2.0

## End-to-end journey

**Discover → Register → Declare Provider/Commercial Status → Enter Provider Identity & Business Information → Create Public Profile → Add Services → Set Turkish Service Areas → Set Availability → Submit Verification/Credentials → Profile Activation → Receive Matched Opportunity → Review Request → Quote / Clarify → Customer Accepts → Booking → Communication → Perform Service → Payment → Review/Reputation → Repeat**

| Stage | Provider action | Turkey-localised requirement | Current implementation |
|---|---|---|---|
| Discover | Understands platform value | Provider-facing Turkish copy and value proposition | Design requirement |
| Register | Creates account | Phone/email account; phone-verification state should be recorded | Account implemented; phone verification timestamp proposed |
| Declare Status | Selects provider status | `non_merchant`, `esnaf`, or `tacir`; optional `entity_type` | Proposed |
| Identity/Business Info | Provides onboarding data | Name/legal name; applicable KEP, tax, MERSİS and registered address | Proposed restricted table |
| Public Profile | Creates customer-facing profile | Public name, bio, experience, profile image; never expose restricted identifiers | Core implemented; image proposed |
| Add Services | Selects category and service details | Turkish category labels; TRY pricing; quote-first compatible | Implemented |
| Service Area | Selects where work is offered | `İl → İlçe → Mahalle` for discovery; optional radius | Partially implemented; neighbourhood localisation proposed |
| Availability | Sets working windows | Default timezone `Europe/Istanbul` | Implemented |
| Verification | Uploads relevant evidence | Identity + category-dependent `izin/ruhsat/lisans/diploma/MYK/etc.` | Status exists; credential records proposed |
| Profile Activation | Becomes customer-visible | Public/restricted field separation | Partial |
| Receive Opportunity | Gets matched request | Mobile/push-first interaction is recommended; email fallback | Data foundation exists; matching later |
| Review Request | Checks scope/location/time/budget | Location can be shown at the privacy-appropriate level | Implemented |
| Quote / Clarify | Sends price and message | Fast quote UX; current Request → Quote flow preserved | Implemented |
| Customer Accepts | Quote accepted | Other quote state handling remains backend business rule | Implemented |
| Booking | Appointment created | `Europe/Istanbul` timestamps/availability consistency | Implemented |
| Communication | Confirms details | Turkish UI; REST persistence currently | Implemented foundation |
| Perform Service | Completes work | Booking state lifecycle | Foundation implemented |
| Payment | Records lifecycle | Payment model is still project/client decision | Mock lifecycle only |
| Review/Reputation | Receives review | Rating, comments, punctuality/quality signals | Implemented |
| Repeat | Updates services/availability | Mobile-friendly provider dashboard | Backend supported; provider UI needed |

## Provider-side UI/UX handoff

1. Provider Sign Up / Role Upgrade
2. Provider Status Selection (`Tacir/Esnaf Olmayan`, `Esnaf`, `Tacir`)
3. Identity / Business Information
4. Turkish Address Entry
5. Provider Public Profile Setup
6. Service Management
7. Service Area Management (`İl`, `İlçe`, `Mahalle`)
8. Availability
9. Verification / Credential Upload
10. Provider Dashboard
11. Job Opportunity Detail
12. Send / Edit Quote
13. Messages
14. Booking Detail
15. Job Completion
16. Reviews / Reputation
17. Portfolio Management

---

# 3. Provider Data Model — V2.0

## 3.1 Current Database V1 remains the baseline

The existing implementation already covers the main provider marketplace structure:

- `users`
- `providers`
- `categories`
- `services`
- `locations`
- `provider_service_areas`
- `availability`
- `service_requests`
- `quotes`
- `bookings`
- `reviews`

V2.0 does **not** replace those tables. It introduces additive proposals where current schema does not fully represent Turkey-localised onboarding/profile requirements.

**Compatibility note:** the current `providers.business_name` is required by Database V1. In V2.0 it should be treated as a customer-facing provider/profile label, not as proof that the provider is legally registered as a business. Legal/commercial identity lives separately in `provider_business_details`.

---

## 3.2 Proposed Turkey-specific provider business identity

### `provider_business_details` — PRIVATE / RESTRICTED

One optional one-to-one row per provider.

| Field | Purpose |
|---|---|
| `provider_id` | FK to provider |
| `entity_type` | `individual` / `legal_entity` |
| `commercial_status` | `non_merchant` / `esnaf` / `tacir` |
| `legal_name` | Legal/person/business identity name used for verification |
| `trade_name` | Ticaret unvanı / işletme adı where applicable |
| `registered_brand_name` | Registered brand name if used |
| `tax_office` | Vergi dairesi, if applicable |
| `tax_number` | Vergi Kimlik No; restricted |
| `mersis_number` | MERSİS No; restricted; applicable to `tacir` branch |
| `kep_address` | KEP address; restricted |
| `registered_location_id` | Exact/private registered or residence address |
| `created_at`, `updated_at` | Audit timestamps |

### Conditional validation rule

- `commercial_status = esnaf`: expect KEP + tax number + registered address and a business/trade/brand identifier.
- `commercial_status = tacir`: expect KEP + 16-digit MERSİS number + registered address and a business/trade/brand identifier.
- `commercial_status = non_merchant`: do not require MERSİS/KEP by default; use legal name, residence province/address and verified phone according to onboarding policy.

The final legal/verification rule should be reviewed by the provider-verification owner; the data model only makes the Turkish distinction representable.

---

## 3.3 Phone verification

Current `users.phone` does not express whether the phone number was verified. Because current Turkish marketplace onboarding distinguishes verified phone information, V2.0 proposes:

`users.phone_verified_at TIMESTAMPTZ NULL`

This belongs to the account/authentication layer, not the public Provider table.

---

## 3.4 Turkey-native address model

The current database uses:

```text
country_code
city
district
address
latitude
longitude
```

For `country_code = 'TR'`, V2.0 interprets current fields as:

- `city` → **İl**
- `district` → **İlçe**

and proposes additional optional address components based on the official NVI address standard:

| Internal field | Turkish UI label | Notes |
|---|---|---|
| `neighborhood` | Mahalle | Important for local-service discovery in cities |
| `village_or_town` | Köy / Belde | Optional depending on address type |
| `thoroughfare_type` | Meydan / Bulvar / Cadde / Sokak / Küme Evler | Internal code stays ASCII |
| `thoroughfare_name` | Cadde/Sokak/Bulvar/Meydan Adı | Name of thoroughfare |
| `site_name` | Site | Optional |
| `block_name` | Blok | Optional |
| `building_no` | Dış Kapı No | Exact address; restricted where private |
| `unit_no` | İç Kapı No | Exact address; restricted where private |
| `postal_code` | Posta Kodu | Turkish postal code |
| `address_no` | Adres No / Sabit Tanıtım No | Optional official address identifier if available |

The official NVI standard includes `il`, `ilçe`, village/municipality, neighbourhood, square/boulevard/avenue/street/cluster-house components, site/block, external/internal door number, postal code and a fixed identification number. Not every address uses every optional component.

### Service area vs exact address

- Customer-facing service discovery should normally use **İl / İlçe / Mahalle + radius**.
- Exact registered/home address, building number and unit number are **restricted** and should not be returned in public provider profile payloads by default.

---

## 3.5 Credentials / certificates

### `provider_credentials` — proposed

The V1 provider has only `verification_status`; the client explicitly requires certificate/license upload and portfolio support.

Recommended credential codes use ASCII internal values and Turkish UI labels, for example:

| Internal code | Turkish label |
|---|---|
| `identity` | Kimlik |
| `permit` | İzin |
| `operating_licence` | Ruhsat |
| `professional_licence` | Lisans |
| `driving_licence` | Ehliyet |
| `diploma` | Diploma |
| `service_authorisation` | Servis Yetki Belgesi |
| `trade_registry_document` | Ticaret Sicil Belgesi |
| `chamber_registration` | Oda Kaydı |
| `myk_vocational_qualification` | MYK Mesleki Yeterlilik Belgesi |
| `reference` | Referans |
| `other` | Diğer |

Credentials may optionally reference a service category because qualification requirements vary by occupation.

**Security change in V2.0:** use `document_storage_key` / `document_reference`, not a public `document_url`, for restricted verification documents.

---

## 3.6 Portfolio

`provider_portfolio_items` remains proposed and customer-visible only when `is_public = true`.

Typical fields:

- `provider_id`
- optional `service_id`
- `media_type`
- `media_storage_key`
- optional thumbnail reference
- caption
- sort order
- public flag

---

## 3.7 Public vs restricted provider data

### Public by default

- display name / public business name
- profile description
- profile image
- experience years
- services/categories
- public service areas (province/district/neighbourhood/radius, not exact private address)
- availability summary
- verification badge/status suitable for customers
- public credential badges
- public portfolio
- ratings/reviews

### Restricted by default

- legal name when different from public display name
- tax office / tax number
- MERSİS number
- KEP address
- identity document data
- exact registered/residence address
- building/unit number when it identifies a private address
- credential document storage references
- credential numbers where sensitive
- admin verification notes/rejection reasons
- payout/payment details

---

# 4. What changed from V1 to V2

1. Added a Turkey-native commercial identity model: `non_merchant / esnaf / tacir` plus restricted business information.
2. Added `provider_business_details` instead of putting tax/MERSİS/KEP data in the public `providers` table.
3. Added proposed `users.phone_verified_at`.
4. Expanded the address model from `city/district/address` to an NVI-aligned Turkish structure while preserving existing fields for compatibility.
5. Changed the mobile statement from “primary device = smartphone” to **mobile-first design assumption supported by evidence**.
6. Added TÜİK 2026 digital-usage evidence and June 2026 Armut provider-response evidence.
7. Replaced public-looking `document_url` with restricted `document_storage_key` / `document_reference` semantics.
8. Added Turkish credential labels and stable ASCII internal codes.
9. Preserved `provider_erd_current.mmd` unchanged because it represents the actually implemented Database V1.

---

# 5. Backend/database handoff

The backend owner should review the proposed changes before any migration is merged:

1. decide whether `provider_business_details` belongs in the next migration;
2. decide whether to add `users.phone_verified_at` now or when phone OTP verification is implemented;
3. decide which NVI-aligned location fields are required for MVP forms and which remain optional;
4. add repository/service/API validation for conditional `esnaf/tacir/non_merchant` rules;
5. keep restricted fields out of public provider endpoints;
6. add credential and portfolio owner/admin RBAC;
7. update seed/test fixtures with Turkish example data;
8. run all existing migration/integration/security tests after the database owner converts this proposal into a real migration.

The V2 SQL file is still a **proposal**, not proof that these schema changes are currently live.

---

# 6. Research traceability

Detailed URLs, observations and design impacts are recorded in `turkey_market_sources.md` and the JSON files. Main sources used for V2.0 include:

- Armut — current Kullanıcı Sözleşmesi / provider onboarding information
- Armut Provider Help — matched requests and quote timing, June 2026
- TÜİK — Household ICT Usage Survey 2026
- NVI — Adres Kayıt Sistemi address standard
- Türkiye Ministry of Trade — MERSİS information and MERSİS number guidance
- BTK — KEP official information

This is a product/data-model localisation based on current public sources, not legal advice or a claim that WorkShop AI has completed compliance certification.
