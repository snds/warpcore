CREATE TABLE "usage_counts" (
	"slice" timestamp with time zone NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" bigint NOT NULL,
	"output_tokens" bigint NOT NULL,
	"cost_usd" numeric(14, 6),
	CONSTRAINT "usage_counts_slice_provider_model_pk" PRIMARY KEY("slice","provider","model")
);
--> statement-breakpoint
-- This week's replies so far, so the first page isn't empty. Imported ones ran in another app.
INSERT INTO "usage_counts" ("slice", "provider", "model", "input_tokens", "output_tokens", "cost_usd")
SELECT date_bin('15 minutes', "created_at", '2026-01-01T00:00:00Z'), split_part("model", '/', 1), substr("model", strpos("model", '/') + 1),
	sum(coalesce("input_tokens", 0)), sum(coalesce("output_tokens", 0)), nullif(sum(coalesce("cost_usd", 0)), 0)
FROM "messages"
WHERE "role" = 'assistant' AND "imported_from" IS NULL AND "created_at" > now() - interval '8 days'
	AND "input_tokens" + "output_tokens" > 0
	AND split_part("model", '/', 1) IN ('claude-code', 'chatgpt', 'openrouter', 'anthropic', 'ollama', 'lmstudio')
GROUP BY 1, 2, 3;
