ALTER TABLE "factories" ADD COLUMN "limit_minutes" integer;--> statement-breakpoint
ALTER TABLE "factory_runs" ADD COLUMN "for_ask_id" uuid;--> statement-breakpoint
ALTER TABLE "factory_runs" ADD COLUMN "at_limit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "factory_runs" ADD COLUMN "worked_before" bigint DEFAULT 0 NOT NULL;