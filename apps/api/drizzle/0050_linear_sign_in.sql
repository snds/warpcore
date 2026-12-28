ALTER TABLE "linear_connection" ALTER COLUMN "secret_sealed" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "linear_connection" ADD COLUMN "refresh_sealed" "bytea";