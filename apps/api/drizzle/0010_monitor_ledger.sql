CREATE TABLE "monitor_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "monitor_issues_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"owner_sub" text NOT NULL,
	"partition" text DEFAULT 'personal' NOT NULL,
	"signature" text NOT NULL,
	"code" text NOT NULL,
	"severity" text NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"excerpt" text,
	"count" integer NOT NULL,
	"sessions" integer NOT NULL,
	"first_seen" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"receipt" jsonb,
	"digested_count" integer DEFAULT 0 NOT NULL,
	"linear_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_issues_signature" UNIQUE("owner_sub","signature"),
	CONSTRAINT "monitor_issues_number" UNIQUE("number"),
	CONSTRAINT "monitor_issues_personal_only" CHECK (partition = 'personal')
);
--> statement-breakpoint
CREATE TABLE "monitor_links" (
	"issue_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"task_id" uuid,
	"ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_links_ref" UNIQUE("issue_id","session_id","ref")
);
--> statement-breakpoint
CREATE TABLE "monitor_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"partition" text DEFAULT 'personal' NOT NULL,
	"session_id" uuid NOT NULL,
	"through" timestamp with time zone NOT NULL,
	"worst" text NOT NULL,
	"issue_ids" jsonb NOT NULL,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitor_reviews_through" UNIQUE("session_id","through"),
	CONSTRAINT "monitor_reviews_personal_only" CHECK (partition = 'personal')
);
--> statement-breakpoint
ALTER TABLE "monitor_links" ADD CONSTRAINT "monitor_links_issue_id_monitor_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."monitor_issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_links" ADD CONSTRAINT "monitor_links_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_reviews" ADD CONSTRAINT "monitor_reviews_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "monitor_issues_owner" ON "monitor_issues" USING btree ("owner_sub","status","last_seen" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "monitor_links_session" ON "monitor_links" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "monitor_reviews_owner" ON "monitor_reviews" USING btree ("owner_sub","created_at" DESC NULLS LAST);