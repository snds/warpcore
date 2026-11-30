CREATE TABLE "linear_connection" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_sub" text NOT NULL,
	"team_key" text NOT NULL,
	"client_id" text NOT NULL,
	"secret_sealed" "bytea" NOT NULL,
	"token_sealed" "bytea" NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
