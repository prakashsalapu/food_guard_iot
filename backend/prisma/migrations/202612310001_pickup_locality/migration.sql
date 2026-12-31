-- Derive only a coarse place name from recognised saved pickup addresses.
-- Generated storage backfills existing donations and stays in sync on edits.
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION foodguard_pickup_locality(address text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE p text[]; n integer; locality text;
BEGIN
  p := regexp_split_to_array(trim(address), '\s*,\s*');
  n := cardinality(p);
  IF n < 5 OR p[1] !~* '^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}$' OR lower(p[n]) <> 'india' THEN RETURN NULL; END IF;
  IF p[n-1] ~ '^[0-9]{6}$' THEN locality := p[n-3];
  ELSIF p[n-1] ~ '[0-9]{6}$' THEN locality := p[n-2];
  ELSE RETURN NULL; END IF;
  IF locality IS NULL OR locality ~ '[0-9+]' OR locality ~* '\m(district|road|street|lane|highway|building|floor|house|apartment|colony)\M' THEN RETURN NULL; END IF;
  RETURN trim(locality);
END;
$$;
ALTER TABLE donations ADD COLUMN pickup_locality text GENERATED ALWAYS AS (foodguard_pickup_locality(pickup_address)) STORED;
COMMIT;
