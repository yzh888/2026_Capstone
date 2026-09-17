-- WorkShop AI
-- 010_service_request_targeting.sql
--
-- Week 7: a service request is now addressed to the one provider the customer
-- selected, instead of being readable by every provider. Two nullable columns
-- carry that target, plus an idempotency key so a retried submission cannot
-- create a second request.
--
-- provider_id is ON DELETE RESTRICT on purpose. A NULL provider_id means "row
-- created before targeting existed" and stays readable by any provider, so
-- SET NULL would silently turn a private targeted request into a public one
-- the moment a provider row was removed. service_id may be SET NULL because
-- provider_id alone decides who can read the request.
--
-- submission_fingerprint stores a hash of the creation payload as it was first
-- accepted, so a later PATCH to the request cannot make a genuine retry look
-- like a changed submission.

ALTER TABLE service_requests
  ADD COLUMN provider_id UUID,
  ADD COLUMN service_id UUID,
  ADD COLUMN submission_id UUID,
  ADD COLUMN submission_fingerprint CHAR(64);

ALTER TABLE service_requests
  ADD CONSTRAINT service_requests_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  ADD CONSTRAINT service_requests_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE SET NULL,
  ADD CONSTRAINT service_requests_service_requires_provider_check
    CHECK (service_id IS NULL OR provider_id IS NOT NULL),
  ADD CONSTRAINT service_requests_submission_pair_check
    CHECK ((submission_id IS NULL) = (submission_fingerprint IS NULL));

CREATE INDEX service_requests_provider_status_idx
  ON service_requests (provider_id, status);

CREATE INDEX service_requests_service_idx
  ON service_requests (service_id);

-- Scoped to the customer so one customer's key can never return another
-- customer's request, and enforced in the database so two concurrent retries
-- cannot both insert.
CREATE UNIQUE INDEX service_requests_customer_submission_unique
  ON service_requests (customer_id, submission_id)
  WHERE submission_id IS NOT NULL;
