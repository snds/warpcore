CREATE TABLE "monitor_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"partition" text DEFAULT 'personal' NOT NULL,
	"task_id" uuid NOT NULL,
	"issue_id" text NOT NULL,
	"code" text NOT NULL,
	"state" text NOT NULL,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_holds_once" UNIQUE("task_id","issue_id"),
	CONSTRAINT "monitor_holds_personal_only" CHECK (partition = 'personal')
);
--> statement-breakpoint
CREATE INDEX "monitor_holds_open" ON "monitor_holds" USING btree ("state");