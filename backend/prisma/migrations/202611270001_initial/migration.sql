-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER');

-- CreateEnum
CREATE TYPE "Approval" AS ENUM ('PENDING', 'APPROVED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('SERVING', 'KG');

-- CreateEnum
CREATE TYPE "TokenPurpose" AS ENUM ('VERIFY', 'RESET');

-- CreateEnum
CREATE TYPE "Category" AS ENUM ('COOKED', 'BAKERY', 'PRODUCE', 'OTHER');

-- CreateEnum
CREATE TYPE "DonationStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('AWAITING_CLAIM', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD', 'DELIVERED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeviceMode" AS ENUM ('SIMULATED', 'PHYSICAL');

-- CreateEnum
CREATE TYPE "ReadingQuality" AS ENUM ('COMPLETE', 'DEGRADED');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "approval" "Approval" NOT NULL DEFAULT 'PENDING',
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "user_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "adult_contact" TEXT NOT NULL,
    "address" TEXT,
    "service_point" geography(Point,4326) NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "capacities" (
    "orphanage_id" UUID NOT NULL,
    "unit" "Unit" NOT NULL,
    "maximum" DECIMAL(12,3) NOT NULL,
    "reserved" DECIMAL(12,3) NOT NULL DEFAULT 0,

    CONSTRAINT "capacities_pkey" PRIMARY KEY ("orphanage_id","unit")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "refresh_digest" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "purpose" "TokenPurpose" NOT NULL,
    "digest" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "donor_id" UUID NOT NULL,
    "private_asset_key" TEXT NOT NULL,
    "verified_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "donations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "donor_id" UUID NOT NULL,
    "category" "Category" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "allergens" TEXT[],
    "storage_history" TEXT NOT NULL,
    "prepared_at" TIMESTAMPTZ(6) NOT NULL,
    "use_by" TIMESTAMPTZ(6) NOT NULL,
    "pickup_point" geography(Point,4326) NOT NULL,
    "pickup_address" TEXT NOT NULL,
    "photo_id" UUID,
    "status" "DonationStatus" NOT NULL DEFAULT 'AVAILABLE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "donations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "donation_id" UUID NOT NULL,
    "orphanage_id" UUID NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'ACCEPTED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "food_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "donation_id" UUID NOT NULL,
    "orphanage_id" UUID NOT NULL,
    "volunteer_id" UUID,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'AWAITING_CLAIM',
    "version" INTEGER NOT NULL DEFAULT 1,
    "pickup_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "checklist" JSONB,
    "packaging" TEXT,
    "rule_id" UUID,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "iot_devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "mode" "DeviceMode" NOT NULL,
    "credential_ref" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "adc_max" INTEGER NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6),

    CONSTRAINT "iot_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "device_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(6) NOT NULL,
    "end_at" TIMESTAMPTZ(6),

    CONSTRAINT "device_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensor_readings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assignment_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "boot_id" UUID NOT NULL,
    "sequence" BIGINT NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "temperature_c" DOUBLE PRECISION,
    "humidity_pct" DOUBLE PRECISION,
    "gas_resistance_ohm" DOUBLE PRECISION,
    "pressure_hpa" DOUBLE PRECISION,
    "mq2_raw" INTEGER,
    "buzzer" BOOLEAN NOT NULL,
    "quality" "ReadingQuality" NOT NULL,

    CONSTRAINT "sensor_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category" "Category" NOT NULL,
    "version" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "demo" BOOLEAN NOT NULL,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "risk_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" UUID NOT NULL,
    "reading_id" UUID,
    "rule_id" UUID NOT NULL,
    "cause" TEXT NOT NULL,
    "severity" "Severity" NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ack_actor_id" UUID,
    "ack_at" TIMESTAMPTZ(6),
    "resolution_actor_id" UUID,
    "resolution_at" TIMESTAMPTZ(6),
    "inspection" TEXT,
    "disposition" TEXT,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_challenges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" UUID NOT NULL,
    "orphanage_id" UUID NOT NULL,
    "code_digest" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "invalidated_at" TIMESTAMPTZ(6),
    "used_at" TIMESTAMPTZ(6),

    CONSTRAINT "receipt_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waste_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" UUID NOT NULL,
    "accepted_quantity" DECIMAL(12,3) NOT NULL,
    "rejected_quantity" DECIMAL(12,3) NOT NULL,
    "unit" "Unit" NOT NULL,
    "reason" TEXT,
    "disposal_outcome" TEXT,

    CONSTRAINT "waste_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" UUID NOT NULL,
    "volunteer_id" UUID NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "point" geography(Point,4326) NOT NULL,
    "accuracy_m" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "location_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "resource_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(6),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "protected_token" TEXT NOT NULL,
    "token_digest" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "from_state" TEXT,
    "to_state" TEXT,
    "reason" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "timestamp" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lease_until" TIMESTAMPTZ(6),
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "last_error" TEXT,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "actor_id" UUID NOT NULL,
    "route" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_digest" TEXT NOT NULL,
    "result_reference" UUID NOT NULL,
    "result_status" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("actor_id","route","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_digest_key" ON "sessions"("refresh_digest");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_family_id_idx" ON "sessions"("family_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_digest_key" ON "auth_tokens"("digest");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_idx" ON "auth_tokens"("user_id");

-- CreateIndex
CREATE INDEX "auth_tokens_expires_at_idx" ON "auth_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "photos_private_asset_key_key" ON "photos"("private_asset_key");

-- CreateIndex
CREATE INDEX "photos_donor_id_idx" ON "photos"("donor_id");

-- CreateIndex
CREATE UNIQUE INDEX "photos_id_donor_id_key" ON "photos"("id", "donor_id");

-- CreateIndex
CREATE INDEX "donations_status_use_by_idx" ON "donations"("status", "use_by");

-- CreateIndex
CREATE INDEX "donations_donor_id_idx" ON "donations"("donor_id");

-- CreateIndex
CREATE INDEX "donations_photo_id_donor_id_idx" ON "donations"("photo_id", "donor_id");

-- CreateIndex
CREATE INDEX "food_requests_orphanage_id_idx" ON "food_requests"("orphanage_id");

-- CreateIndex
CREATE INDEX "food_requests_donation_id_idx" ON "food_requests"("donation_id");

-- CreateIndex
CREATE UNIQUE INDEX "food_requests_id_donation_id_orphanage_id_key" ON "food_requests"("id", "donation_id", "orphanage_id");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_request_id_key" ON "deliveries"("request_id");

-- CreateIndex
CREATE INDEX "deliveries_orphanage_id_status_idx" ON "deliveries"("orphanage_id", "status");

-- CreateIndex
CREATE INDEX "deliveries_volunteer_id_status_idx" ON "deliveries"("volunteer_id", "status");

-- CreateIndex
CREATE INDEX "deliveries_donation_id_idx" ON "deliveries"("donation_id");

-- CreateIndex
CREATE INDEX "deliveries_rule_id_idx" ON "deliveries"("rule_id");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_id_orphanage_id_key" ON "deliveries"("id", "orphanage_id");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_request_id_donation_id_orphanage_id_key" ON "deliveries"("request_id", "donation_id", "orphanage_id");

-- CreateIndex
CREATE UNIQUE INDEX "iot_devices_code_key" ON "iot_devices"("code");

-- CreateIndex
CREATE INDEX "device_assignments_delivery_id_start_at_idx" ON "device_assignments"("delivery_id", "start_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_assignments_id_device_id_key" ON "device_assignments"("id", "device_id");

-- CreateIndex
CREATE INDEX "sensor_readings_assignment_id_captured_at_id_idx" ON "sensor_readings"("assignment_id", "captured_at", "id");

-- CreateIndex
CREATE INDEX "sensor_readings_device_id_captured_at_idx" ON "sensor_readings"("device_id", "captured_at");

-- CreateIndex
CREATE INDEX "sensor_readings_captured_at_idx" ON "sensor_readings"("captured_at");

-- CreateIndex
CREATE UNIQUE INDEX "sensor_readings_device_id_boot_id_sequence_key" ON "sensor_readings"("device_id", "boot_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "risk_rules_category_version_key" ON "risk_rules"("category", "version");

-- CreateIndex
CREATE INDEX "alerts_delivery_id_created_at_idx" ON "alerts"("delivery_id", "created_at");

-- CreateIndex
CREATE INDEX "alerts_reading_id_idx" ON "alerts"("reading_id");

-- CreateIndex
CREATE INDEX "alerts_rule_id_idx" ON "alerts"("rule_id");

-- CreateIndex
CREATE INDEX "receipt_challenges_expires_at_idx" ON "receipt_challenges"("expires_at");

-- CreateIndex
CREATE INDEX "receipt_challenges_orphanage_id_idx" ON "receipt_challenges"("orphanage_id");

-- CreateIndex
CREATE UNIQUE INDEX "waste_records_delivery_id_key" ON "waste_records"("delivery_id");

-- CreateIndex
CREATE INDEX "location_history_captured_at_idx" ON "location_history"("captured_at");

-- CreateIndex
CREATE INDEX "location_history_volunteer_id_idx" ON "location_history"("volunteer_id");

-- CreateIndex
CREATE UNIQUE INDEX "location_history_delivery_id_volunteer_id_captured_at_key" ON "location_history"("delivery_id", "volunteer_id", "captured_at");

-- CreateIndex
CREATE INDEX "notifications_owner_id_created_at_id_idx" ON "notifications"("owner_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_owner_id_event_id_key" ON "notifications"("owner_id", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_digest_key" ON "push_tokens"("token_digest");

-- CreateIndex
CREATE INDEX "push_tokens_owner_id_idx" ON "push_tokens"("owner_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_timestamp_idx" ON "audit_logs"("entity_type", "entity_id", "timestamp");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_timestamp_idx" ON "audit_logs"("timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_id_channel_destination_key" ON "outbox"("event_id", "channel", "destination");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "capacities" ADD CONSTRAINT "capacities_orphanage_id_fkey" FOREIGN KEY ("orphanage_id") REFERENCES "profiles"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_donor_id_fkey" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "donations" ADD CONSTRAINT "donations_donor_id_fkey" FOREIGN KEY ("donor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "donations" ADD CONSTRAINT "donations_photo_id_donor_id_fkey" FOREIGN KEY ("photo_id", "donor_id") REFERENCES "photos"("id", "donor_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "food_requests" ADD CONSTRAINT "food_requests_donation_id_fkey" FOREIGN KEY ("donation_id") REFERENCES "donations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "food_requests" ADD CONSTRAINT "food_requests_orphanage_id_fkey" FOREIGN KEY ("orphanage_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_request_id_donation_id_orphanage_id_fkey" FOREIGN KEY ("request_id", "donation_id", "orphanage_id") REFERENCES "food_requests"("id", "donation_id", "orphanage_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_donation_id_fkey" FOREIGN KEY ("donation_id") REFERENCES "donations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_orphanage_id_fkey" FOREIGN KEY ("orphanage_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "risk_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "device_assignments" ADD CONSTRAINT "device_assignments_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "iot_devices"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "device_assignments" ADD CONSTRAINT "device_assignments_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sensor_readings" ADD CONSTRAINT "sensor_readings_assignment_id_device_id_fkey" FOREIGN KEY ("assignment_id", "device_id") REFERENCES "device_assignments"("id", "device_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_reading_id_fkey" FOREIGN KEY ("reading_id") REFERENCES "sensor_readings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "risk_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_ack_actor_id_fkey" FOREIGN KEY ("ack_actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_resolution_actor_id_fkey" FOREIGN KEY ("resolution_actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "receipt_challenges" ADD CONSTRAINT "receipt_challenges_delivery_id_orphanage_id_fkey" FOREIGN KEY ("delivery_id", "orphanage_id") REFERENCES "deliveries"("id", "orphanage_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "receipt_challenges" ADD CONSTRAINT "receipt_challenges_orphanage_id_fkey" FOREIGN KEY ("orphanage_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "waste_records" ADD CONSTRAINT "waste_records_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "location_history" ADD CONSTRAINT "location_history_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "location_history" ADD CONSTRAINT "location_history_volunteer_id_fkey" FOREIGN KEY ("volunteer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "audit_logs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
