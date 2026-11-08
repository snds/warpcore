ALTER TYPE "public"."task_state" ADD VALUE 'paused' BEFORE 'needs_you';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "policy" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "urgent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "gaming" jsonb;