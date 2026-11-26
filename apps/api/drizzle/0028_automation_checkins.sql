ALTER TYPE "public"."automation_run_outcome" ADD VALUE 'asked' BEFORE 'failed';--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;