# WorkShop AI - Codex Project Rules

## Project context

- This repository is the WorkShop AI university software project: a local-service marketplace connecting customers with service providers.
- The active milestone is Week 3: Backend API V1, Database V1, authentication, and customer/provider account foundations.
- Requirements are authoritative in `/docs`. Read the relevant documents before making architectural or scope decisions.
- Do not silently implement features assigned to later weeks. Call out a proposed scope expansion and wait for approval.

## Technical direction

- Build the backend with Node.js, Express.js, JavaScript, and versioned REST endpoints under `/api/v1`.
- PostgreSQL is the primary relational database. Do not substitute MongoDB for the Week 3 database.
- Keep SQL migrations and relationships explicit and easy to inspect. Avoid a large ORM unless a documented requirement justifies it.
- Keep the layered structure understandable for a university team. Prefer direct, conventional code over unnecessary abstraction.
- Use UUIDs for major business entities, `TIMESTAMPTZ` for timestamps, integer minor units for money, and explicit constraints/foreign-key deletion behavior.

## Security and configuration

- Never commit secrets, real credentials, access tokens, private keys, or a populated `.env` file.
- Store password credentials only as Argon2 hashes. Never store or log plaintext passwords.
- OAuth credentials for Google and Apple must remain environment configuration; never invent working credentials.
- Validate untrusted input and use least-privilege authorization as endpoints are added.

## Change discipline

- Keep changes within the current milestone and the user's approved task.
- Add or update tests for behavior changes and run the relevant test suite after changes.
- Do not claim that an application, database, container, migration, or test works unless it was actually run successfully.
- If an environmental dependency cannot be exercised, document the exact limitation and the manual verification path.
- Keep the README, ERD, database plan, migrations, and code synchronized as Database V1 evolves.

