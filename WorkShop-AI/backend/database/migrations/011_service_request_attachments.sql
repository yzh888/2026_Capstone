-- WorkShop AI
-- 011_service_request_attachments.sql
--
-- Week 7 Stage 2: photos and short video clips a customer attaches to their
-- service request. Only metadata and a relative storage key live here; the
-- bytes stay on the filesystem under the private upload root.
--
-- storage_key is checked to start with 'private/' so an attachment can never be
-- recorded against the publicly served upload area, whatever the caller sends.
--
-- ON DELETE CASCADE keeps rows from outliving their request. Note that a cascade
-- removes database rows only: the stored file is deleted by the application in
-- the delete path. Requests are cancelled or closed rather than hard-deleted, so
-- the cascade is a safety net rather than a normal path.

CREATE TABLE service_request_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id UUID NOT NULL,
  uploaded_by UUID NOT NULL,
  storage_key TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT service_request_attachments_request_fk
    FOREIGN KEY (service_request_id) REFERENCES service_requests (id) ON DELETE CASCADE,
  CONSTRAINT service_request_attachments_uploader_fk
    FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT service_request_attachments_storage_key_unique UNIQUE (storage_key),
  CONSTRAINT service_request_attachments_storage_key_private_check
    CHECK (storage_key LIKE 'private/%'),
  CONSTRAINT service_request_attachments_filename_nonempty_check
    CHECK (BTRIM(original_filename) <> ''),
  CONSTRAINT service_request_attachments_mime_check
    CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  CONSTRAINT service_request_attachments_size_check
    CHECK (size_bytes > 0)
);

CREATE INDEX service_request_attachments_request_created_idx
  ON service_request_attachments (service_request_id, created_at);

CREATE INDEX service_request_attachments_uploader_idx
  ON service_request_attachments (uploaded_by);
