ALTER TABLE "sessions" ADD COLUMN "repo_remote" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "repo_base_ref" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "earlier_diff" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "asked_seq" integer;