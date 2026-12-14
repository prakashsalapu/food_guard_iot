BEGIN;

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TYPE "AuthProvider" AS ENUM ('GOOGLE');

CREATE TABLE provider_identities (
  provider "AuthProvider" NOT NULL,
  subject text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  email text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject),
  UNIQUE (user_id, provider)
);

CREATE TABLE google_auth_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  browser_digest text NOT NULL,
  expires_at timestamptz(6) NOT NULL,
  subject text,
  email text,
  display_name text,
  authoritative_email boolean NOT NULL DEFAULT false,
  link_user_id uuid
);
CREATE INDEX google_auth_flows_expires_at_idx ON google_auth_flows(expires_at);

COMMIT;
