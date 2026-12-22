CREATE SCHEMA IF NOT EXISTS dashamlav_private;
SET LOCAL search_path=dashamlav_private,pg_catalog;
REVOKE ALL ON SCHEMA dashamlav_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS "accounts" (
	"owner" text NOT NULL,
	"slot" integer NOT NULL,
	"label" text NOT NULL,
	"client_id" text NOT NULL,
	"app_key" text NOT NULL,
	"app_secret" text NOT NULL,
	"token" text,
	"token_date" text,
	"pending" text,
	"pending_at" bigint,
	"last_error" text,
	"updated_at" text NOT NULL,
	PRIMARY KEY("owner", "slot")
);

CREATE TABLE IF NOT EXISTS "snapshots" (
	"owner" text NOT NULL,
	"slot" integer NOT NULL,
	"date" text NOT NULL,
	"captured_at" text NOT NULL,
	"payload" text NOT NULL,
	PRIMARY KEY("owner", "slot", "date")
);

CREATE TABLE IF NOT EXISTS "rationale_notes" (
	"owner" text NOT NULL,
	"id" text NOT NULL,
	"trade_key" text NOT NULL,
	"basis" text NOT NULL,
	"note" text NOT NULL,
	"source" text,
	"created_at" text NOT NULL,
	PRIMARY KEY("owner", "id")
);

CREATE TABLE IF NOT EXISTS "rationale_searches" (
	"owner" text NOT NULL,
	"id" text NOT NULL,
	"group_key" text NOT NULL,
	"lookup" text NOT NULL,
	"date" text NOT NULL,
	"status" text NOT NULL,
	"items" text NOT NULL,
	"fetched_at" text NOT NULL,
	"detail" text,
	PRIMARY KEY("owner", "id")
);

CREATE TABLE IF NOT EXISTS "rationale_trades" (
	"owner" text NOT NULL,
	"key" text NOT NULL,
	"slot" integer NOT NULL,
	"date" text NOT NULL,
	"symbol" text NOT NULL,
	"lookup" text NOT NULL,
	"group_key" text NOT NULL,
	"trade" text NOT NULL,
	"captured_at" text NOT NULL,
	"recorded_at" text NOT NULL,
	PRIMARY KEY("owner", "key")
);

CREATE INDEX IF NOT EXISTS "rationale_note_trade_time" ON "rationale_notes" ("owner","trade_key","created_at");
CREATE INDEX IF NOT EXISTS "rationale_search_group_time" ON "rationale_searches" ("owner","group_key","fetched_at");
CREATE INDEX IF NOT EXISTS "rationale_trades_owner_date" ON "rationale_trades" ("owner","date","slot");
CREATE INDEX IF NOT EXISTS "rationale_trades_group" ON "rationale_trades" ("owner","group_key");
CREATE TABLE IF NOT EXISTS "rationale_analysis" (
	"owner" text NOT NULL,
	"id" text NOT NULL,
	"trade_key" text NOT NULL,
	"analysis" text NOT NULL,
	"created_at" text NOT NULL,
	PRIMARY KEY("owner", "id")
);

CREATE INDEX IF NOT EXISTS "rationale_analysis_trade_time" ON "rationale_analysis" ("owner","trade_key","created_at");
CREATE TABLE IF NOT EXISTS "rationale_attachments" (
	"owner" text NOT NULL,
	"id" text NOT NULL,
	"trade_key" text NOT NULL,
	"object_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"advisor" text NOT NULL,
	"registration" text NOT NULL,
	"message_at" text,
	"context" text NOT NULL,
	"uploaded_at" text NOT NULL,
	PRIMARY KEY("owner", "id")
);

CREATE INDEX IF NOT EXISTS "rationale_attachment_trade_time" ON "rationale_attachments" ("owner","trade_key","uploaded_at");
CREATE TABLE IF NOT EXISTS "viewer_permission_events" (
	"owner" text NOT NULL,
	"id" text NOT NULL,
	"email" text NOT NULL,
	"event" text NOT NULL,
	"details" text NOT NULL,
	"created_at" text NOT NULL,
	PRIMARY KEY("owner", "id")
);

CREATE INDEX IF NOT EXISTS "viewer_event_time" ON "viewer_permission_events" ("owner","created_at");
CREATE TABLE IF NOT EXISTS "viewer_permissions" (
	"owner" text NOT NULL,
	"email" text NOT NULL,
	"viewer_id" text,
	"all_accounts" integer NOT NULL,
	"slots" text NOT NULL,
	"rationales" integer NOT NULL,
	"active" integer NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	PRIMARY KEY("owner", "email")
);

CREATE INDEX IF NOT EXISTS "viewer_permission_email" ON "viewer_permissions" ("email","active");
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "archived_at" text;
CREATE TABLE IF NOT EXISTS attachment_blobs(owner text NOT NULL, object_key text NOT NULL, body bytea NOT NULL, PRIMARY KEY(owner,object_key));
CREATE UNIQUE INDEX IF NOT EXISTS accounts_client_unique ON accounts(owner,upper(client_id));
REVOKE ALL ON ALL TABLES IN SCHEMA dashamlav_private FROM PUBLIC;
