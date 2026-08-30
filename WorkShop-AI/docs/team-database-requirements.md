# Additional Team Database Requirements

## Authentication
- Separate auth_accounts table
- Support password, Google and Apple
- password_hash uses Argon2
- OAuth identities use provider_user_id
- One user can have multiple login methods

## Service Requests
Add:
- raw_query
- description
- budget
- preferred date/time
- urgency

## Services
Add:
- description
- skills/tags

## Providers
Add:
- profile_description
- experience_years

## Provider Service Areas
Add:
- geographic service range
- radius

## Reviews
Add:
- written review
- detailed rating dimensions

## AI Data Foundation
Add:
- user interaction logging
- recommendation logging

Leave room for future pgvector embeddings.

Do NOT implement AI recommendation or embedding generation in Week 3.