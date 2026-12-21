BEGIN;
SET LOCAL search_path = public, extensions;
CREATE TYPE "RequirementStatus" AS ENUM ('PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'EXPIRED');

CREATE TABLE "food_requirements" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "orphanage_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "donor_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "category" "Category" NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL CHECK ("quantity" > 0 AND ("unit" <> 'SERVING' OR "quantity" = trunc("quantity"))),
  "unit" "Unit" NOT NULL,
  "description" TEXT NOT NULL,
  "location" geography(Point,4326) NOT NULL,
  "address" TEXT NOT NULL,
  "required_by" TIMESTAMPTZ(6) NOT NULL,
  "status" "RequirementStatus" NOT NULL DEFAULT 'PENDING',
  "reservation_id" UUID UNIQUE REFERENCES "food_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "food_requirements_fulfilment_pair" CHECK (("donor_id" IS NULL) = ("reservation_id" IS NULL)),
  CONSTRAINT "food_requirements_status_link" CHECK (("status" IN ('ACCEPTED', 'IN_PROGRESS', 'FULFILLED')) = ("reservation_id" IS NOT NULL))
);
-- Supabase can grant new public tables to API roles by default. Requirement
-- access is enforced by the backend, so deny direct API access as well.
ALTER TABLE "food_requirements" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "food_requirements" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "food_requirements" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "food_requirements" FROM authenticated;
  END IF;
END $$;
CREATE UNIQUE INDEX "food_requests_id_orphanage_id_key" ON "food_requests"("id", "orphanage_id");
ALTER TABLE "food_requirements" ADD CONSTRAINT "food_requirements_reservation_owner_fkey"
  FOREIGN KEY ("reservation_id", "orphanage_id") REFERENCES "food_requests"("id", "orphanage_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "food_requirements_orphanage_id_created_at_idx" ON "food_requirements"("orphanage_id", "created_at");
CREATE INDEX "food_requirements_status_required_by_idx" ON "food_requirements"("status", "required_by");
CREATE INDEX "food_requirements_location_gist" ON "food_requirements" USING GIST ("location");

ALTER TABLE "deliveries" ADD COLUMN "destination_point" geography(Point,4326), ADD COLUMN "destination_address" TEXT;
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_destination_snapshot_pair" CHECK (("destination_point" IS NULL) = ("destination_address" IS NULL));
COMMIT;
