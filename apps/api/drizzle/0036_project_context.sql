ALTER TABLE "projects" ADD COLUMN "context_kind" text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "context_path" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "context_confirmed_at" timestamp with time zone;