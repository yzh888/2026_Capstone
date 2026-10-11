# AI Reasoning V3 — Portable Source Handoff Package

This directory contains the actual accepted source bytes for team review. It is a source handoff, not a runnable standalone application, deployment approval or a completed team transfer/sign-off.

源码交接包已准备：50 个 Backend V3 模块、11 个新增 Frontend Assistant 文件；共享文件只提供选择性集成说明。SQL 仅作参考，须先核对目标迁移历史。尚未 transfer 到团队分支，未签收或部署；正式 Phase 6 付费评估仍独立受阻。

## Contents and paths

| Package path | Meaning |
|---|---|
| WorkShop-AI/backend/src/ai-v3/ | All 50 accepted production modules, unchanged bytes and accepted per-file freeze hashes. |
| WorkShop-AI/frontend/src/ | Exactly 11 NEW Assistant API/protocol/page/hook/component/type/schedule/style files. Shared host implementations are deliberately omitted. |
| WorkShop-AI/docs/ | Approved API/evaluation/Phase 6/integration/acceptance documentation. Portable copies have sanitized paths/references and separately recorded hashes; source remains unchanged. |
| AI_V3_ARCHITECTURE_SPEC.md | Approved design reference; current implementation/API/guide governs where historical design statements differ. |
| REFERENCE_ONLY/WorkShop-AI/backend/database/migrations/009_ai_v3_foundation.sql | Foundation DDL reference ONLY; do not execute or wholesale copy into destination migrations. |
| WorkShop-AI/backend/tests/ai-v3/evaluation/ | Accepted source freeze plus 53-scenario corpus/rubric as evidence/reference only, not a packaged evaluation harness or production dependencies. |
| SELECTIVE_INTEGRATION.md; SHARED_FILE_REQUIREMENTS.json | Reviewed shared Backend/Frontend integration guidance and current fingerprints; no whole shared file replacement copies. |
| SELECTIVE_DELTAS/formatMinorCurrencyExact.ts.fragment | Exact V3-only formatter/comment bytes extracted from shared currency.ts; selective addition only, never a module replacement. |
| IMPORT_REQUIREMENTS.json; DEPENDENCIES.json | Complete static relative-import classification and observed dependency/engine requirements. |
| SOURCE_VERSION.json; SOURCE_FILE_MANIFEST.json | Branch/HEAD/uncommitted-source identity and exact copied-file SHA-256 inventory. |
| DOCUMENT_REFERENCE_MAP.json | Original-to-package reference mapping, including SQL relocation and deliberately excluded report/test/local evidence. |
| PRIVACY_CHECK.json; VERIFICATION.json | Scoped packaging/privacy/hash verification, not runtime/test results. |
| FILE_MANIFEST.json; FILE_MANIFEST.sha256 | Full payload inventory/checksums; manifest excludes itself and its checksum sidecar to avoid self-reference. The sidecar authenticates manifest bytes. |

Repository-relative paths start at `<GIT_ROOT>`, with WorkShop-AI/ retained. Package-relative paths mirror this layout except explicitly relocated REFERENCE_ONLY SQL. Documentation copies are sanitized for portability; they are not claimed byte-identical to originals. Historical documentation-task statements remain about those prior tasks. `<PROJECT_ROOT>` = `<GIT_ROOT>/WorkShop-AI`; absolute checkout location is redacted provenance, not a runtime requirement. No team transfer is claimed here. Excluded report/harness references are explicit non-links; historical evidence retains artifact basenames only and is not bundled. SQL links point to REFERENCE_ONLY. See DOCUMENT_REFERENCE_MAP.json. The approved Phase 6 summary supplies the portable accepted evidence, not private raw logs.

## Version and verification

Source branch: SHUXUAN_RANKING_V2_PR; HEAD: 100aec843a603209c3b0eec38439c1a5684b5d77. Inspected local origin/main: 72b93a08a5ba82a0b766d389ca7a89307424d1e7; this is NOT verified current remote/team destination. The 50 V3 modules and 11 Assistant files include uncommitted work, so HEAD alone is insufficient. All 50 Backend modules match the accepted source freeze. Frontend hashes identify the current owner-accepted working-tree snapshot; no historical frontend hash attestation is invented.

The receiving team should check FILE_MANIFEST.sha256, each FILE_MANIFEST.json entry, and every transferred production file against SOURCE_FILE_MANIFEST.json; retain the source version and record actual destination identities. SHA-256 establishes byte identity, not execution success or who approved a deployment. This task runs no tests, SQL, Docker, application startup or external provider requests.

The new portable ZIP has an independent .zip.inventory.json listing every archive entry/hash and a .zip.sha256 checksum; the original package/ZIP are preserved. It contains this package only, not the output directory's preparation helpers. Neither ZIP nor source has been sent to the receiving team.

## Prerequisites and real integration blockers

1. Confirm actual team destination commit/dirty state and shared owners. Verify compatible existing host interfaces in IMPORT_REQUIREMENTS.json; Backend closure has eight shared host files, Frontend closure has 18. They are receiving-host prerequisites, not omitted new V3 sources.
2. Selectively integrate app routes/startup and pinned OpenAI 7.28.0 while preserving team dependencies. Locked SDK requires Node >=22; host package's >=20 declaration alone is insufficient. NEVER wholesale replace team server.js or package/lock files: team Socket.IO, notification jobs and lifecycle may be lost.
3. Reconcile the confirmed migration-number conflict: the inspected local team main uses 009 for bookings, while this branch uses 009 for V3; later aliases/numbering differ too. Review actual destination ledger/schema and preserve applied filenames/checksums/data. Approve and rehearse a forward-only migration separately; no number or execution is approved by this package.
4. Frontend selectively applies the seven shared route/navigation/search/modal/form/quote/currency adaptations. Retain JWT/customer guards and strict current V3 DTO contracts. No conversation-list endpoint, automatic model turn or automatic booking is introduced.
5. Securely configure approved V3/DB/JWT/provider variables, single AI-serving process and non-destructive startup; the shared Compose command includes migration AND seed. Do not blindly run it against preserved data. Verify destination readiness, recovery and rollback separately. Actual provider availability needs explicit authorization; formal Phase 6 paid quality pilot is not a source-handoff prerequisite.

No unresolved new-source omission blocks this package. New ranking methods, Python service, RAG/MCP, prompt redesign, production spending framework, evaluation-harness deployment or UI rewrite are not required handoff improvements.

## Ownership and acceptance

| Owner | Remaining receiving responsibility |
|---|---|
| Backend | Confirm destination/host/auth/DB interfaces; selective routes/startup/dependencies; approved forward migration; secure staging, single-process lifecycle/rollback and persistence/error acceptance. |
| Frontend | Integrate the 11 new files plus reviewed shared adaptations; preserve auth/search/quote flows; verify cards, exact money, reload/recovery and optional autocomplete configuration. |
| Lin Shao + actual account owner | Coordinate native Responses continuation/schema, approved model/effort/capabilities, provider entitlement/privacy and separately authorized availability/billing. Do not replace the tested adapter by assumption. |
| Shuxuan | Verify recipient per-file identities, maintain reasoning/authority/grounding contracts and explain historical deterministic evidence; support joint acceptance without claiming team transfer or signatures. |

Stage A Source Handoff Accepted requires actual transferred inventory/identity, contracts/docs, secret-free package, identified owners/destination and recorded outstanding work. It does not require all 37 destination tests to pass. Stage B Integrated Deployment Accepted requires applicable destination Backend/Frontend/DB/deployment evidence and owner approval. Neither completes formal paid Phase 6 quality evaluation. All destination checklist items remain PENDING / NOT RUN; Phase 5 local manual acceptance is owner-reported, not repeated staging proof.

## Exclusions

No populated .env, credentials, JWT, private customer/account data, historical conversation dumps, protected spend journals/keys, encrypted demo launcher, demo/evaluation DB/volume, node_modules, .git, generated builds or unrelated legacy Ranking V2 files. report.md/raw local evidence and all executable Phase 6 operator/controller/spending harness files are omitted. Synthetic scenario specifications and approved aggregate evidence remain explicitly synthetic/historical.

## Portable edition verification

Machine-specific evidence paths and checkout locations are sanitized only in this edition. FILE_MANIFEST/SOURCE_FILE_MANIFEST distinguish unchanged accepted source, edited documentation and regenerated metadata. Original 84-file package and repository are untouched. All 50 Backend modules, 11 Frontend additions, SQL reference and exact source fragment retain their original SHA-256. Original package name: AI_V3_SOURCE_HANDOFF_20261010T054434Z. No raw evidence was transferred or bundled.
