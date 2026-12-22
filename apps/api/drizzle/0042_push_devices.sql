CREATE TABLE "push_devices" (
	"endpoint_hash" text PRIMARY KEY NOT NULL,
	"owner_sub" text NOT NULL,
	"device_sealed" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_key" (
	"id" text PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"private_sealed" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE INDEX "push_devices_owner" ON "push_devices" USING btree ("owner_sub");