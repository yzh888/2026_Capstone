# Pricing product implementation and development contract

The Backend foundation is technically accepted. **The original Week 10 AI Pricing product is not accepted.** There is no approved real-data pilot, genuine provider dataset or Director-approved comparison policy. Production Pricing remains disabled.

## Implemented business path

Migration `028_pricing_declarations.sql` creates a nullable-by-absence declaration for an existing listing or quotation. It backfills nothing and changes no legacy amount meanings. The declaration records the exact current amount/currency/category/revision, explicit basis/quantity/versioned scope/inclusions, provider confirmation time and separate review identity/reference. Source edits invalidate it; confirmation or review updates the source revision. Reconfirmation resets prior review. A provider cannot attest independent verification or edit another provider's record. An independent active administrator reviews a specific current declaration, with an evidence reference and a different identity from its confirmer.

Authenticated API at `/api/v1/pricing-declarations`:

- `GET /service/:id` or `/quote/:id`: provider-owned current amount as a decimal minor-unit string, source revision, current details or null, review status or unknown.
- `PUT /service/:id` or `/quote/:id`: provider only; body `{expected_amount_minor, expected_revision, details}`. Details are strict `provider-price-declaration-v1` with explicit `currency {code,fraction_digits,registry_version}`, `basis {price_kind,unit,quantity}` and `scope {scope_key,scope_version,label,terms_key,terms_version,inclusions {labor,materials,tax,travel}}`. No defaults assign legacy terms. A source conflict is 409; another owner's record is unavailable.
- `POST /service/:id/review` or `/quote/:id/review`: administrator only; `{declaration_id,expected_revision,status:'verified'|'rejected',reference}`. No self-review. The reference and reviewer are not public/model facts.

Existing provider service editing and pending-quote detail pages include explicit declaration forms. Unknown metadata stays unknown until those forms are deliberately completed. A reviewed declaration is not proof that a job was paid.

`declared-listings.js` reads the accepted category/active-provider/public-serviceable cohort, with its complete ordered 257th sentinel, then joins current declarations in the same source statement. It uses the existing exact calculation engine and strict source schemas; source classes and whole package definitions are supplied by an explicit Backend policy registry. Missing policy returns insufficiency without querying prices. Approved thresholds and packages are never inferred from model text. This component can evaluate current declared listing facts; the old r2 production Evidence reader continues refusing numerical production claims. The separate v3 declared-source Evidence composition now implements that production-shaped path, with default-off admission and explicit pilot/data/policy gates; it is not enabled or accepted on genuine data.

`quotation-comparison.js` loads only a current quote belonging to the authenticated customer through its request, eligible linked service/provider/category and exact currency. It requires matching versioned terms, quantity, inclusions and the request's exact server-resolved location. Missing terms, stale/inactive quotes or mismatched contexts yield cannot_compare; foreign owners receive no amount. It locks the quote/provider during finalization and computes the signed rational minor-unit difference from the unrounded provider median. It makes no fairness verdict and performs no quote/booking mutation.

## Guarded synthetic customer flow

`createPricingDevelopment` is opt-in, requires `NODE_ENV=test`, an exact `pricing_product_<8 hex>` database and matching `pricing-synthetic:<8 hex>` database comment checked on every transaction, and a synthetic-only fixture policy. It returns the existing branded Pricing integration and the same guarded transaction owner. It adds no LLM client or model choice. Default application startup does not import or enable this composition.

`createPricingDevelopmentService` requires an explicitly injected development Responses transport and reuses `createAiV3Runtime` and `createConversationService`; its service can be passed to the existing V3 router. No paid transport is created by the development helper. `/api/v1/ai-v3/pricing-capabilities` reports the service's trusted enabled state; the default service reports false.

The customer sends the existing V3 message with optional `pricing_selection: {service_id}` or `{quote_id}` and explicit `pricing_response_version:'pricing-product-v1'`. Selection IDs come from the customer, never model tool arguments. Ownership and current terms are rechecked in the Backend. Missing category/location uses existing V3 confirmation tools; missing package cannot generate a range. The tool still takes `{}`. The final DTO preserves the accepted deterministic listing response and adds `product_version` and `quotation`; comparison uses the original grounded exact statistic and rechecks the quote on the final transaction/client immediately before saving. Replay/history retain the original supported response contract and owner checks. Quote IDs/amounts do not enter model context. No new evidence version weakens old production restrictions.

The existing React conversation component accepts an explicit `pricingDevelopmentEnabled` flag (default false) for the synthetic comparison controls. Its request receipt preserves selection/version across exact retries. The response/history parser accepts the versioned synthetic Pricing DTO, rejects private extra projection fields and invalid statistical/quotation shapes, and the existing history UI displays the deterministic explanation and synthetic/paid-market limitations. A host must wire the development service and flag explicitly in an isolated synthetic environment; these are not an enabled customer pilot.

## Continued functional implementation

The subsequent uncommitted implementation adds the separate v3 declared-source Evidence writer/reader and opt-in marketplace composition, prospective observation migration 029, historical/UTC-period analysis, first-submission demand aggregation, evaluated seasonal-naive baseline and versioned customer DTO. The old r2 production guard is unchanged. The original v1 development composition remains synthetic-only; the new narrowly scoped v3 composition is implemented, still disabled and without genuine-data approval. Details, data definitions, limits and configuration are in `pricing-functional-contract.md`.

The actual HTTP serializer and existing-conversation request receipt now preserve Pricing selectors/version; the previous implementation dropped them. An owned pending quote can hand off to the existing assistant behind a trusted server capability check. The new administrator-only GET review endpoint supplies the current declaration/revision for the existing POST review workflow. No model or conversation app was added.

## Original requirement coverage

Functional closure now supplies the durable default-OFF production registry/admission/deployment composition, with empty authority/installation registries and no approved values (migration 029). Normal V3 startup reuses its existing single transport. Explicit declaration-version manifests bind admitted sources; current approval/role/account/deployment/enrollment checks and locks protect final persistence. The actual protected Assistant route is now registered in App.tsx. Temporal review bounds, demand ingestion availability, UTC session independence and mixed-version historical reads have focused regressions. See the functional contract for lifecycle APIs, operational provisioning boundaries and browser-demo instructions. Genuine environment/data/policy approval remains absent.

| Requirement | Current implementation | Product acceptance |
|---|---|---|
| Local price reference | Exact provider-balanced listing median and empirical interval, complete category/serviceable cohort | Synthetic technical demonstration only; genuine data acceptance blocked |
| Provider price, basis, scope, inclusions, freshness | Explicit declaration collection, current-source binding and separate review | Genuine collection/review still needed |
| Category/location and natural-language question | Existing V3 transport/tools, structured confirmation, guarded selection and deterministic response/history | Mocked transport demonstration; no genuine customer/model pilot |
| Owned quotation comparison | Strict owner/current quote relationship, exact comparable terms and signed difference; safe cannot_compare | Technical synthetic path; genuine quote/cohort acceptance blocked |
| Average paid local market price | No paid-job population and no arithmetic market-average claim | Unsupported |
| Historical listing pricing | Prospective immutable source events and exact comparable-period medians/changes | Synthetic validation; genuine observations and policy pending |
| Time dimension | Observed confirmation-period comparison in explicit UTC periods | No dynamic surcharge terms or inferred seasonal/weekend adjustment |
| Observed demand / initial forecast | First-open submission adapter, full daily counts, rolling holdout seasonal-naive baseline | Synthetic validation; live policy/coverage/volume/quality gates required |

Run the established `npm run test:pricing:offline` for the inherited 1,072 cases plus the new product cases; no baseline test was removed. Instance-pinned PostgreSQL tests use only their newly created database and stay outside normal discovery. Synthetic success is not real-market acceptance. The Director's pending comparison-policy proposal is in `pricing-product-policy-proposal.md`.
