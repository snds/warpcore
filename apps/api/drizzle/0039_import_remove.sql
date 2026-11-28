ALTER TABLE "imports" ADD COLUMN "previous_state" text;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "remove_files" boolean DEFAULT false NOT NULL;