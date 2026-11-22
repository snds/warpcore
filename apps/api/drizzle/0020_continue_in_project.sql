CREATE TYPE "public"."suggestion_outcome" AS ENUM('offered', 'kept', 'moved');--> statement-breakpoint
CREATE TABLE "session_suggestions" (
	"session_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_sub" text NOT NULL,
	"outcome" "suggestion_outcome" DEFAULT 'offered' NOT NULL,
	"score" numeric(6, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_suggestions_session_id_project_id_pk" PRIMARY KEY("session_id","project_id")
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "moved_to_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "moved_message_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "session_suggestions" ADD CONSTRAINT "session_suggestions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_suggestions" ADD CONSTRAINT "session_suggestions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_moved_to_id_sessions_id_fk" FOREIGN KEY ("moved_to_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- T1.6: projects made from tags in 0017 all started personal. A project any work chat is filed in is work, so a
-- personal conversation is never offered it, and the reverse (B.3: never across the privacy line).
UPDATE "projects" SET "partition" = 'work'
WHERE EXISTS (SELECT 1 FROM "sessions" AS "s" WHERE "s"."project_id" = "projects"."id" AND "s"."partition" = 'work');
