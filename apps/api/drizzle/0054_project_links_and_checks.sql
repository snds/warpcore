ALTER TABLE "project_asks" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_links" ADD COLUMN "reads" boolean DEFAULT false NOT NULL;