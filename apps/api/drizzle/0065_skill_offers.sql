CREATE TABLE "skill_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"session_id" uuid NOT NULL,
	"field" text NOT NULL,
	"covers" text NOT NULL,
	"needed" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'counting' NOT NULL,
	"thread_id" uuid,
	"before" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "skill_offers" ADD CONSTRAINT "skill_offers_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_offers" ADD CONSTRAINT "skill_offers_thread_id_sessions_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skill_offers_field" ON "skill_offers" USING btree ("owner_sub",lower("field"));