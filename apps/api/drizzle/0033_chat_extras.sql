ALTER TABLE "messages" ADD COLUMN "reply_to_id" uuid;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "reply_excerpt" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "suggestions" jsonb;--> statement-breakpoint
ALTER TABLE "queued_messages" ADD COLUMN "reply_to_id" uuid;--> statement-breakpoint
ALTER TABLE "queued_messages" ADD COLUMN "reply_excerpt" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "checklist" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;