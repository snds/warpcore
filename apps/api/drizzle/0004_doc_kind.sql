CREATE TYPE "public"."doc_kind" AS ENUM('canvas', 'note');--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN "kind" "doc_kind" DEFAULT 'canvas' NOT NULL;