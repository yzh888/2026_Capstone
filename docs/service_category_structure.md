# WorkShop AI - Service Category Structure

## 1. Purpose

The service-category structure provides a shared taxonomy for customer searches, service requests, provider listings and future AI classification. It is designed for an initial Turkish local-services marketplace and supports later expansion without changing the core model.

## 2. Design Principles

The category structure should:

- Be understandable to customers who may not know the correct trade.
- Support both provider service listings and customer requests.
- Allow parent-child categories.
- Support category-specific credential and verification rules.
- Use stable lowercase URL/API slugs.
- Allow activation and deactivation without deleting historical records.
- Keep the MVP taxonomy deliberately small.
- Allow AI to map natural-language problems to a category or subcategory.
- Keep provider-specific titles separate from the shared category taxonomy.

## 3. Category Data Model

The existing database supports a hierarchical taxonomy through the following structure:

```text
Category
|-- id
|-- parent_id
|-- name
|-- slug
|-- is_active
|-- created_at
`-- updated_at
```

| Field | Purpose |
| --- | --- |
| `id` | Unique category identifier |
| `parent_id` | Optional parent category identifier |
| `name` | Human-readable category name |
| `slug` | Stable API and URL identifier |
| `is_active` | Controls whether the category is selectable |
| `created_at` | Creation timestamp |
| `updated_at` | Last-update timestamp |

The `parent_id` field permits a parent category to contain subcategories. A provider's individual listing is associated with a category through `services.category_id`.

## 4. Initial MVP Categories

The six categories already present in the current database seed should be retained for the MVP:

1. Cleaning
2. Electrician
3. Plumbing
4. Locksmith
5. Air-conditioner Maintenance
6. Home Appliance Repair

These categories match the client's Week 2 examples and provide sufficient variety to test scheduled, urgent, quotation-based and repair services without creating an excessively broad initial release.

## 5. Proposed MVP Hierarchy

```text
Local Services
|
|-- Cleaning
|   |-- Regular Home Cleaning
|   |-- Deep Cleaning
|   |-- Move-in / Move-out Cleaning
|   `-- Office Cleaning
|
|-- Electrician
|   |-- Electrical Fault Repair
|   |-- Lighting Installation
|   |-- Socket and Switch Repair
|   `-- Emergency Electrician
|
|-- Plumbing
|   |-- Leak Repair
|   |-- Drain Unblocking
|   |-- Tap and Fixture Installation
|   `-- Emergency Plumber
|
|-- Locksmith
|   |-- Emergency Lockout
|   |-- Lock Replacement
|   |-- Key Duplication
|   `-- Security Lock Installation
|
|-- Air-conditioner Maintenance
|   |-- Routine Maintenance
|   |-- Fault Diagnosis and Repair
|   |-- Cleaning
|   `-- Installation and Removal
|
`-- Home Appliance Repair
    |-- Washing Machine Repair
    |-- Refrigerator Repair
    |-- Dishwasher Repair
    |-- Oven and Cooker Repair
    `-- Small Appliance Repair
```

The six top-level categories are currently seeded in the database. The subcategories above are a proposed product taxonomy and must not be reported as already inserted or implemented.

## 6. Provider Service Listing Contract

Each provider-specific service listing should contain:

| Field | Purpose |
| --- | --- |
| `provider_id` | Provider offering the service |
| `category_id` | Selected category or subcategory |
| `title` | Provider-specific service title |
| `description` | Detailed service description |
| `price_minor` | Reference price stored in minor currency units |
| `currency` | Three-letter currency code; normally `TRY` for Turkey |
| `skills` | Searchable skills or keywords |
| `status` | `draft`, `active`, `inactive` or `archived` |

The shared category describes what type of work is offered; the service listing describes how a particular provider offers that work.

## 7. Category-specific Business Rules

| Category | Typical urgency | MVP booking model | Suggested verification |
| --- | --- | --- | --- |
| Cleaning | Low to medium | Quote-first | Identity verification |
| Electrician | Medium to high | Quote-first | Identity and relevant professional credential where required |
| Plumbing | Medium to high | Quote-first | Identity and professional evidence where applicable |
| Locksmith | High | Quote-first | Enhanced identity and business/credential review |
| Air-conditioner Maintenance | Medium | Quote-first | Identity and relevant technical credential |
| Home Appliance Repair | Medium | Quote-first | Identity and technical credential or experience evidence |

Exact mandatory licence and certificate requirements must be confirmed with the client and checked against applicable Turkish regulations before enforcement.

## 8. Phase 2 Category Expansion

```text
Home and Property
|-- Painting
|-- Carpentry
|-- Furniture Assembly and Repair
|-- Renovation
|-- Gardening
`-- Moving Services

Care Services
|-- Babysitting
|-- Elderly Care
`-- Pet Care

Technology Services
|-- Computer Repair
|-- Mobile Device Repair
|-- Network Installation
`-- Smart-home Installation

Personal and Professional Services
|-- Tutoring
|-- Beauty Services
|-- Event Services
`-- Automotive Assistance
```

Care categories should not be activated until enhanced screening, privacy, safeguarding and reference requirements are defined.

## 9. Category Governance

- Only administrators should create, rename, activate or deactivate shared categories.
- Categories referenced by historical records should be deactivated rather than deleted.
- Duplicate names and slugs must not be permitted.
- A category must not reference itself as its parent.
- Category slugs should remain stable after release to avoid breaking API or analytics references.
- A provider may offer multiple service listings across permitted categories.
- Category-specific required credentials should be configured separately from public category names.
- AI classification confidence should be recorded, and customers must be able to correct the selected category.

## 10. Decisions Requiring Client Confirmation

1. Whether the six seeded categories are approved as the final MVP category set.
2. Which subcategories should be included in the first user interface.
3. Which categories require mandatory certificates or licences.
4. Whether any category requires instant booking rather than quotation-first booking.
5. Whether a listed price means fixed, starting-from or indicative price.
6. Whether care services are within the assessed MVP scope.

