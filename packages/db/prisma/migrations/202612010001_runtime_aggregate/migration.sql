-- AnyGrok v0.4 executable runtime aggregate. Business database ONLY.
-- The normalized 66-table SQL in docs is design input, not this migration.
-- No extension, native schema access, native triggers, native credentials or business seeds.
CREATE SCHEMA IF NOT EXISTS "anygrok_business";
REVOKE CREATE ON SCHEMA "anygrok_business" FROM PUBLIC;

CREATE TABLE "anygrok_business"."runtime_state" (
  "id" TEXT NOT NULL DEFAULT 'platform',
  "version" INTEGER NOT NULL DEFAULT 1,
  "revision" BIGINT NOT NULL DEFAULT 0,
  "digest" VARCHAR(71) NOT NULL,
  "payload" JSONB NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "runtime_state_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "runtime_state_singleton" CHECK ("id" = 'platform'),
  CONSTRAINT "runtime_state_version" CHECK ("version" = 1),
  CONSTRAINT "runtime_state_revision" CHECK ("revision" >= 0),
  CONSTRAINT "runtime_state_digest" CHECK ("digest" ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT "runtime_state_payload_object" CHECK (jsonb_typeof("payload") = 'object'),
  CONSTRAINT "runtime_state_domain_version" CHECK (("payload" ->> 'schemaVersion') IS NOT NULL AND ("payload" ->> 'schemaVersion') = '1')
);
REVOKE ALL ON TABLE "anygrok_business"."runtime_state" FROM PUBLIC;
COMMENT ON TABLE "anygrok_business"."runtime_state" IS
  'v0.4 single business aggregate; all writers lock singleton FOR UPDATE. Not the normalized 66-table repository.';
-- Application role: USAGE on this schema + SELECT/INSERT/UPDATE on this table only.
-- Runtime never performs DDL, DELETE, TRUNCATE, CREATE EXTENSION, native SQL or database discovery.
