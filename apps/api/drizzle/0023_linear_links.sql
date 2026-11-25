CREATE TABLE "linear_links" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"issue_id" text NOT NULL,
	"issue_url" text,
	"agent_session_id" text,
	"status" text,
	"plan_key" text,
	"recap_key" text,
	"synced_at" timestamp with time zone,
	"error" text,
	"retry_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "linear_links" ADD CONSTRAINT "linear_links_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "linear_links_retry" ON "linear_links" USING btree ("retry_at");