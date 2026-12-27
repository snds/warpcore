CREATE TABLE "connected_apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"needs_sign_in" boolean DEFAULT false NOT NULL,
	"rules" jsonb NOT NULL,
	"tools" jsonb NOT NULL,
	"sign_in_sealed" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connected_apps_url" UNIQUE("owner_sub","url")
);
