CREATE TABLE "monitor_digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"partition" text DEFAULT 'personal' NOT NULL,
	"day" text NOT NULL,
	"body" text NOT NULL,
	"items" integer NOT NULL,
	"urgent" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_digests_day" UNIQUE("owner_sub","day"),
	CONSTRAINT "monitor_digests_personal_only" CHECK (partition = 'personal')
);
--> statement-breakpoint
CREATE INDEX "monitor_digests_owner" ON "monitor_digests" USING btree ("owner_sub","created_at" DESC NULLS LAST);