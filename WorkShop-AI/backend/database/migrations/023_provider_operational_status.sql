-- Provider operating eligibility is independent of account and verification
-- status. Existing providers remain active by default.
ALTER TABLE providers
  ADD COLUMN operational_status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD CONSTRAINT providers_operational_status_check
    CHECK (operational_status IN ('active', 'suspended'));

-- Preserve the unavailable state of legacy verification-suspended providers.
-- Their previous verification outcome is unknown, so leave
-- verification_status unchanged.
UPDATE providers
SET operational_status = 'suspended'
WHERE verification_status = 'suspended';

-- Supports the planned admin list filtered by operating status and ordered
-- by creation time, with a stable id tie-breaker.
CREATE INDEX idx_providers_operational_created
  ON providers (operational_status, created_at DESC, id DESC);