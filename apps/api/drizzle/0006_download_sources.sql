CREATE TABLE "download_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_sub" text NOT NULL,
	"name" text NOT NULL,
	"scheme" text NOT NULL,
	"host" text NOT NULL,
	"port" integer,
	"path_prefix" text NOT NULL,
	"projects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"key_header" text,
	"key_sealed" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "download_sources_owner" ON "download_sources" USING btree ("owner_sub","created_at");