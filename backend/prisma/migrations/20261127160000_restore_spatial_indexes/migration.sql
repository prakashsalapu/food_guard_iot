-- The applied 20261127151255_init migration dropped these custom PostGIS indexes.
-- They are now represented in schema.prisma so subsequent Prisma diffs preserve them.
CREATE INDEX IF NOT EXISTS profiles_service_point_gist ON profiles USING gist(service_point);
CREATE INDEX IF NOT EXISTS donations_pickup_point_gist ON donations USING gist(pickup_point);
CREATE INDEX IF NOT EXISTS location_history_point_gist ON location_history USING gist(point);
