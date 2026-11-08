CREATE TYPE "public"."task_state" AS ENUM('planned', 'queued', 'running', 'needs_you', 'done', 'stopped', 'failed');--> statement-breakpoint
CREATE TABLE "task_allowances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"project_tag" text NOT NULL,
	"question" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_allowances_question" UNIQUE("owner_sub","project_tag","question")
);
--> statement-breakpoint
CREATE TABLE "task_events" (
	"task_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"event" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_events_task_seq" UNIQUE("task_id","seq")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"session_id" uuid NOT NULL,
	"title" text NOT NULL,
	"instructions" text NOT NULL,
	"plan" jsonb NOT NULL,
	"alias" text NOT NULL,
	"spend_cap_usd" numeric(8, 4) NOT NULL,
	"spent_usd" numeric(12, 6),
	"repo_remote" text NOT NULL,
	"repo_base_ref" text NOT NULL,
	"state" "task_state" DEFAULT 'planned' NOT NULL,
	"open_step" integer,
	"steps_done" integer DEFAULT 0 NOT NULL,
	"waiting" jsonb,
	"checkpoint" jsonb,
	"diff" text,
	"outcome" text,
	"resolution" text,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"stop_asked_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ran_ms" integer DEFAULT 0 NOT NULL,
	"run_started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_owner_updated" ON "tasks" USING btree ("owner_sub","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tasks_session" ON "tasks" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "tasks_state" ON "tasks" USING btree ("state");