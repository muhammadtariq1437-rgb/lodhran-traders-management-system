-- SaaS: platform owner accounts, subscriptions, payments and per-business logo/stamp.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "legacy_brand" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Every business that exists before this migration is the original client and keeps the built-in brand files.
UPDATE "organizations" SET "legacy_brand" = true;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "platform_admins" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "username" text NOT NULL,
  "name" text NOT NULL,
  "password_hash" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "last_login_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "platform_admins_username" ON "platform_admins" (lower("username"));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "platform_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "admin_id" uuid NOT NULL REFERENCES "platform_admins"("id"),
  "token_hash" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "platform_sessions_token" ON "platform_sessions" ("token_hash");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscriptions" (
  "organization_id" uuid PRIMARY KEY NOT NULL REFERENCES "organizations"("id"),
  "plan" text DEFAULT 'basic' NOT NULL,
  "billing" text DEFAULT 'monthly' NOT NULL,
  "price" numeric(16, 2) DEFAULT '0' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "paid_until" date,
  "grace_days" integer DEFAULT 7 NOT NULL,
  "contact_phone" text,
  "notes" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The original client: founder plan, free, never expires.
INSERT INTO "subscriptions" ("organization_id", "plan", "billing", "price", "status", "paid_until", "notes")
SELECT "id", 'founder', 'free', 0, 'active', NULL, 'First client (founder plan)' FROM "organizations"
ON CONFLICT ("organization_id") DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "subscription_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "amount" numeric(16, 2) NOT NULL,
  "paid_on" date NOT NULL,
  "method" text NOT NULL,
  "reference" text,
  "covers_until" date,
  "note" text,
  "recorded_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "subscription_payments_amount_pos" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_payments_org" ON "subscription_payments" ("organization_id", "paid_on");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "org_assets" (
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "kind" varchar(10) NOT NULL,
  "mime" varchar(40) NOT NULL,
  "data" bytea NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "org_assets_pk" PRIMARY KEY ("organization_id", "kind")
);
--> statement-breakpoint
-- Keep the original client's business details explicit now that the app's defaults are generic.
UPDATE "settings" s SET "data" = jsonb_set(s."data", '{business}',
  '{"name":"Lodhran Traders","representative":"Dr M Faheem","phones":["0304-4294952","0340-8883009"],"tagline":"Dealers in All Kinds of Poultry Medicines"}'::jsonb || coalesce(s."data"->'business', '{}'::jsonb))
FROM "organizations" o WHERE o."id" = s."organization_id" AND o."legacy_brand";
