CREATE TABLE "profile_image_cleanup" ("asset_key" TEXT NOT NULL, "owner_id" UUID NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0, "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "profile_image_cleanup_pkey" PRIMARY KEY ("asset_key"));
CREATE INDEX "profile_image_cleanup_next_attempt_at_idx" ON "profile_image_cleanup"("next_attempt_at");
