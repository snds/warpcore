CREATE TYPE "public"."session_named_by" AS ENUM('person', 'auto');--> statement-breakpoint
ALTER TABLE "docs" DROP CONSTRAINT "docs_session_id_sessions_id_fk";
--> statement-breakpoint
ALTER TABLE "docs" ALTER COLUMN "session_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN "owner_sub" text;--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "named_by" "session_named_by";--> statement-breakpoint
-- T1.3 back-fill. Every title so far was given by a person or by the work that started the chat, so Warpcore
-- never renames them (E.1, rule 1).
UPDATE "sessions" SET "named_by" = 'person' WHERE "title" IS NOT NULL;--> statement-breakpoint
-- A doc's owner and project come from its chat; a chat in no project files its docs in Unsorted, like its tasks.
UPDATE "docs" SET "owner_sub" = "s"."owner_sub", "project_id" = "s"."project_id"
FROM "sessions" AS "s" WHERE "s"."id" = "docs"."session_id";--> statement-breakpoint
INSERT INTO "projects" ("owner_sub", "name", "folder", "unsorted")
SELECT DISTINCT "owner_sub", 'Unsorted', 'unsorted', true FROM "docs" WHERE "project_id" IS NULL AND "owner_sub" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "docs" SET "project_id" = (
  SELECT "p"."id" FROM "projects" AS "p"
  WHERE "p"."owner_sub" = "docs"."owner_sub" AND ("p"."unsorted" OR "p"."name" = 'Unsorted' OR "p"."folder" = 'unsorted')
  ORDER BY "p"."unsorted" DESC LIMIT 1
)
WHERE "project_id" IS NULL;--> statement-breakpoint
ALTER TABLE "docs" ALTER COLUMN "owner_sub" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "docs" ALTER COLUMN "project_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "docs_owner_updated" ON "docs" USING btree ("owner_sub","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "docs_project" ON "docs" USING btree ("project_id");