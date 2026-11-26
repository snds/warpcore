ALTER TYPE "public"."automation_run_outcome" ADD VALUE 'started' BEFORE 'failed';--> statement-breakpoint
ALTER TYPE "public"."automation_run_outcome" ADD VALUE 'needs_approval' BEFORE 'failed';--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "repo_remote" text;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "spend_cap_usd" numeric;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;