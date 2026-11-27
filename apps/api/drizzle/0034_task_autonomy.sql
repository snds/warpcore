ALTER TYPE "public"."automation_run_outcome" ADD VALUE 'skipped';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "done_when" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "autonomy" text DEFAULT 'ask' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "base_sha" text;