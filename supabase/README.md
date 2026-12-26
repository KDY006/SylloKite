# Supabase Cloud

This directory contains the SQL migrations for SylloKite. On a new Supabase Cloud project, run `migrations/001_init.sql` followed by `migrations/002_auth_history.sql` in the SQL Editor. The migrations create the application schema, row-level security policies, and the private `syllokite-pdfs` bucket.

Configure an ES256 signing key in Supabase Auth and add `http://localhost:3000/auth/callback` to the redirect URLs. Use the same project URL and publishable API key in both application environments. Set the secret API key only in the backend environment, as `SUPABASE_SERVICE_ROLE_KEY`.
