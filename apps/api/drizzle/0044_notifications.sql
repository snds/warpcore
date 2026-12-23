CREATE TABLE "notification_trays" (
	"owner_sub" text PRIMARY KEY NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"key" text NOT NULL,
	"stamp" text NOT NULL,
	"kind" text NOT NULL,
	"tone" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"count" integer,
	"action" jsonb,
	"can_snooze" boolean DEFAULT false NOT NULL,
	"due_at" timestamp with time zone,
	"at" timestamp with time zone NOT NULL,
	"raised_at" timestamp with time zone NOT NULL,
	"read_at" timestamp with time zone,
	"snoozed_until" timestamp with time zone,
	"cleared_at" timestamp with time zone,
	"marked_at" timestamp with time zone,
	CONSTRAINT "notifications_key" UNIQUE("owner_sub","key")
);
