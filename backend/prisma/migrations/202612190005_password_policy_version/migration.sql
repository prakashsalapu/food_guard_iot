-- Existing passwords cannot be assessed from bcrypt hashes. They are assessed
-- after credential verification or replaced through the reset flow.
ALTER TABLE "users" ADD COLUMN "password_policy_version" INTEGER NOT NULL DEFAULT 0;
