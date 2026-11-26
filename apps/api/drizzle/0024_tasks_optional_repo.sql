ALTER TABLE "tasks" ALTER COLUMN "repo_remote" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "repo_base_ref" DROP NOT NULL;