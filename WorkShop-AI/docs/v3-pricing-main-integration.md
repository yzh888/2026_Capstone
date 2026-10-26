# Main integration candidate: V3 and Pricing

This branch reconciles the accepted V6 V3 foundation and Pricing source delivery with Main's output language, category ancestry, current rationale DTO, external conversation store, dynamic categories and Marketplace UI. It does not activate a production Pricing pilot.

## Runtime and protocol

- Ordinary Customer admission retains the original six native tools. Only an authorized Pricing session receives the seventh tool on the same Responses loop. Aggregate prices never establish provider capabilities.
- V3 public cards retain optional provider-reported service descriptions and Location Authority metadata while accepting historical cards without these properties. Main rationale `facts` and `need_description` remain optional and strict. Pricing v1/v2 readers are preserved; nullable quotation validation uses named fields rather than object insertion order.
- Main's explicit recovery reads, paginated history, translated notices and per-account cooldowns are retained. Search admission callbacks acknowledge transport only; failed turns do not confirm draft location/schedule inputs. A newer processing turn and failed poll keep historical actions disabled. An immutable retry preserves its original context and Pricing selector.
- Install compatible readers before enabling writers. An already-open old strict SPA can reject new optional fields. A coordinated release/reload and saved-history canary are required; rolling deployment and rollback have not been validated here. Do not remove authority fields or relax parsing/grounding to accommodate old clients.

## Database

Fresh installations require team migrations 001–027 and Pricing 028–029. There is no Pricing 024 in the delivery tree. Applied checksums are immutable: a historical database containing gaps cannot be repaired by copying this package or editing its ledger. Backend must separately plan its data-preserving upgrade.

Pricing approval authority, installation, version, approval and customer admission tables start empty. The deployment singleton is disabled. No migration authorizes a production pilot. Observation events are prospective; they do not backfill paid prices or demand history.

## Reproducible unpaid validation

Use existing lockfiles: `npm ci` in Backend, Frontend and Mobile. Some existing Frontend tests import Mobile modules and require its Expo dependency/tsconfig. Do not edit lockfiles to work around that dependency.

1. Create a NEW disposable PostgreSQL database, volume and localhost-only port. Its name must match `pricing_product_<eight lower-case hex digits>` and must not name a preserved acceptance database. Give it the database comment `pricing-synthetic:<same eight digits>` only after independently verifying its ownership.
2. Supply `NODE_ENV=test`, `DB_HOST=127.0.0.1`, its distinct `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SCHEMA=public`, `V3_DELIVERY_DATABASE` and `V3_DELIVERY_MARKER` through a private process environment. Never put credentials in Git or command logs. Set V3 and Pricing disabled for ordinary startup.
3. Run the existing `node database/scripts/migrate.js` against that NEW database. Verify all 29 source checksums and repeat idempotently. Never run this command against a preserved gap-containing database.
4. From Backend, run `node scripts/test-v3-pricing-delivery.cjs`. The runner verifies database identity/comment and preloads a local-only network guard. It exercises real HTTP authentication, repositories, transactions, ownership, final grounding and persisted history using synthetic model responses, not inference.
5. To run the complete Backend suite with the same guard, use `node scripts/test-v3-pricing-delivery.cjs --json --outputFile=<external-report-path>`.
6. From Frontend, run `npx vitest run --maxWorkers=2` and `npm run build`. Bounded workers avoid unrelated suite contention; assertions and timeouts are not disabled.

The focused PostgreSQL suite also checks current category ancestry, same-client Pricing finalization, declaration review/invalidation, quote changes, first-Open demand, Campaign RESTRICT, source cascades, real rollback and disabled startup records. It creates/drops its own random test schema only within the verified disposable database. Numerical facts and provider claims are explicitly synthetic. No model/network expertise or production performance is established by these tests.

## Remaining release gate

The inherited `database-static.test.js` / `db:validate` artifact validator cannot parse Pricing's anonymous table CHECK constraints; its ERD/expected totals still cover the older 27-migration platform. The same failure reproduces before Main integration. It is retained as a failing CI gate, not skipped or relabelled PASS. PostgreSQL execution of 001–029 and the focused acceptance suite pass, but that does not repair the static artifact validator. Backend must reconcile its parser, complete ERD/constraint/index audit and expected inventory before team merge. Do not edit migration checksums or discard the test.

Shuxuan/AI owns reasoning/provenance/objective and evidence contracts. Backend owns the static schema gate, historical upgrade, genuine policies/data/admission and deployment activation. Frontend owns reader-first rollout, stale SPA refresh, localized Pricing UI and actual responsive browser acceptance. Team Main, original development worktrees and preserved data are outside this candidate's mutations.
