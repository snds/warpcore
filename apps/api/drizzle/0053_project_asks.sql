CREATE TABLE "project_asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"from_project_id" uuid NOT NULL,
	"from_session_id" uuid NOT NULL,
	"to_project_id" uuid NOT NULL,
	"to_session_id" uuid,
	"parent_id" uuid,
	"words" text NOT NULL,
	"alias" text NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"answer" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pressed_at" timestamp with time zone,
	"told_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "asks" ADD COLUMN "for_ask_id" uuid;--> statement-breakpoint
ALTER TABLE "project_links" ADD COLUMN "asks" text DEFAULT 'ask' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_asks" ADD CONSTRAINT "project_asks_from_project_id_projects_id_fk" FOREIGN KEY ("from_project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_asks" ADD CONSTRAINT "project_asks_from_session_id_sessions_id_fk" FOREIGN KEY ("from_session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_asks" ADD CONSTRAINT "project_asks_to_project_id_projects_id_fk" FOREIGN KEY ("to_project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_asks" ADD CONSTRAINT "project_asks_to_session_id_sessions_id_fk" FOREIGN KEY ("to_session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_asks_from" ON "project_asks" USING btree ("from_session_id","created_at");--> statement-breakpoint
CREATE INDEX "project_asks_to" ON "project_asks" USING btree ("to_session_id");