ALTER TABLE "projects" ADD COLUMN "skills" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "added" jsonb DEFAULT '[]'::jsonb NOT NULL;