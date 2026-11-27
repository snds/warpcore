ALTER TABLE "projects" ADD COLUMN "repos" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "default_repo" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "linear" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "notify" text DEFAULT 'needs_you' NOT NULL;