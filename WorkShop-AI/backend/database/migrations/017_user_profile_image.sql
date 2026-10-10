-- WorkShop AI
-- 017_user_profile_image.sql
--
-- Account-level profile photo for every user (customers included).
-- Providers keep their own public business photo in
-- providers.profile_image_storage_key (008); this column is the personal
-- account avatar shown on the customer account page.
--
-- The value is a storage key such as "public/avatar/<uuid>.png", the same
-- format the provider avatar uses. The API never returns the key itself,
-- only the public URL built from it.

ALTER TABLE users
    ADD COLUMN profile_image_storage_key TEXT NULL;

ALTER TABLE users
    ADD CONSTRAINT users_profile_image_storage_key_check
    CHECK (
        profile_image_storage_key IS NULL
        OR profile_image_storage_key LIKE 'public/avatar/%'
    );
