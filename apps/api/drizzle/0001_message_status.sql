CREATE TYPE "public"."message_status" AS ENUM('complete', 'interrupted', 'cancelled');--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "status" "message_status" DEFAULT 'complete' NOT NULL;