CREATE TABLE "signup_verifications" (
  "email" TEXT PRIMARY KEY,
  "browser_digest" TEXT NOT NULL,
  "code_digest" TEXT,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "sent_at" TIMESTAMPTZ(6) NOT NULL,
  "window_start" TIMESTAMPTZ(6) NOT NULL,
  "send_count" INTEGER NOT NULL DEFAULT 1,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "verified_at" TIMESTAMPTZ(6),
  "password_hash" TEXT
);
CREATE INDEX "signup_verifications_expires_at_idx" ON "signup_verifications" ("expires_at");
CREATE INDEX "signup_verifications_browser_digest_idx" ON "signup_verifications" ("browser_digest");
