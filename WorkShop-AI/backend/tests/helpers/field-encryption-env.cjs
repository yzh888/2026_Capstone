'use strict';
// Fixed, test-only field-encryption key. Runs before each test file, so it
// takes precedence over any key in a developer's .env (dotenv never overrides
// variables that are already set).
process.env.FIELD_ENCRYPTION_KEY = 'dGVzdC1vbmx5LWZpZWxkLWVuY3J5cHRpb24ta2V5ISE=';
process.env.FIELD_ENCRYPTION_KEY_ID = 'test-1';
