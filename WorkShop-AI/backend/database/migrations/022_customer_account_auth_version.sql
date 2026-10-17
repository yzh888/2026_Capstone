-- Version 0 represents sessions issued before account-version checks existed.
-- Increment this value when suspending an account so earlier tokens cannot
-- become valid again after the account is reactivated.
ALTER TABLE users
  ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT users_auth_version_nonnegative_check
    CHECK (auth_version >= 0);