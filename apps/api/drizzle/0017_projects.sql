CREATE TYPE "public"."project_link_kind" AS ENUM('uses', 'feeds', 'shares_repo', 'related');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('conversation', 'project_chat');--> statement-breakpoint
CREATE TABLE "project_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"from_project_id" uuid NOT NULL,
	"to_project_id" uuid NOT NULL,
	"kind" "project_link_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_links_pair" UNIQUE("from_project_id","to_project_id","kind")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_sub" text NOT NULL,
	"name" text NOT NULL,
	"folder" text NOT NULL,
	"home_id" text,
	"partition" "partition" DEFAULT 'personal' NOT NULL,
	"unsorted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "projects_owner_name" UNIQUE("owner_sub","name"),
	CONSTRAINT "projects_owner_folder" UNIQUE("owner_sub","folder")
);
--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_session_id_sessions_id_fk";
--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "session_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "kind" "session_kind" DEFAULT 'conversation' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "project_id" uuid;--> statement-breakpoint
-- T1.2 back-fill (docs/plan/T1-start.md, A2 and A3). One project per distinct tag a person used, named as the tag,
-- with the tag slugged as its folder; a second tag with the same slug gets "-2" and so on.
INSERT INTO "projects" ("owner_sub", "name", "folder")
SELECT "owner_sub", "tag", "slug" || CASE WHEN "n" > 1 THEN '-' || "n" ELSE '' END
FROM (
  SELECT "owner_sub", "tag", "slug", row_number() OVER (PARTITION BY "owner_sub", "slug" ORDER BY "tag") AS "n"
  FROM (
    SELECT DISTINCT "owner_sub", "project_tag" AS "tag",
      coalesce(nullif(trim(both '-' from regexp_replace(lower("project_tag"), '[^a-z0-9]+', '-', 'g')), ''), 'project') AS "slug"
    FROM "sessions"
    WHERE "project_tag" IS NOT NULL AND trim("project_tag") <> ''
  ) AS "tags"
) AS "numbered";--> statement-breakpoint
UPDATE "sessions" SET "project_id" = "p"."id"
FROM "projects" AS "p"
WHERE "p"."owner_sub" = "sessions"."owner_sub" AND "p"."name" = "sessions"."project_tag";--> statement-breakpoint
UPDATE "tasks" SET "project_id" = "s"."project_id"
FROM "sessions" AS "s"
WHERE "s"."id" = "tasks"."session_id" AND "s"."project_id" IS NOT NULL;--> statement-breakpoint
-- Tasks from chats in no project go to each person's Unsorted project. If a tag already holds the name or
-- folder, that project is used instead.
INSERT INTO "projects" ("owner_sub", "name", "folder", "unsorted")
SELECT DISTINCT "owner_sub", 'Unsorted', 'unsorted', true FROM "tasks" WHERE "project_id" IS NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "tasks" SET "project_id" = (
  SELECT "p"."id" FROM "projects" AS "p"
  WHERE "p"."owner_sub" = "tasks"."owner_sub" AND ("p"."unsorted" OR "p"."name" = 'Unsorted' OR "p"."folder" = 'unsorted')
  ORDER BY "p"."unsorted" DESC LIMIT 1
)
WHERE "project_id" IS NULL;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "project_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "engine" text DEFAULT 'claude-code' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_links" ADD CONSTRAINT "project_links_from_project_id_projects_id_fk" FOREIGN KEY ("from_project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_links" ADD CONSTRAINT "project_links_to_project_id_projects_id_fk" FOREIGN KEY ("to_project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "projects_owner_unsorted" ON "projects" USING btree ("owner_sub") WHERE "projects"."unsorted";--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_project" ON "sessions" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "tasks_project" ON "tasks" USING btree ("project_id","created_at");