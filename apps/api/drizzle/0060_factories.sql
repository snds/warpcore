CREATE TABLE "factories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"project_id" uuid NOT NULL,
	"session_id" uuid,
	"name" text NOT NULL,
	"steps" jsonb NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "factory_run_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"step" jsonb NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"thread_id" uuid,
	"given" text,
	"result" text
);
--> statement-breakpoint
CREATE TABLE "factory_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"factory_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"words" text NOT NULL,
	"alias" text NOT NULL,
	"state" text DEFAULT 'working' NOT NULL,
	"sent_back" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "factories" ADD CONSTRAINT "factories_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factories" ADD CONSTRAINT "factories_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factory_run_steps" ADD CONSTRAINT "factory_run_steps_run_id_factory_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."factory_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factory_run_steps" ADD CONSTRAINT "factory_run_steps_thread_id_sessions_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factory_runs" ADD CONSTRAINT "factory_runs_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factory_runs" ADD CONSTRAINT "factory_runs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "factories_project" ON "factories" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "factories_session" ON "factories" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "factory_run_steps_run" ON "factory_run_steps" USING btree ("run_id","position");--> statement-breakpoint
CREATE INDEX "factory_runs_session" ON "factory_runs" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "factory_runs_factory" ON "factory_runs" USING btree ("factory_id","created_at");