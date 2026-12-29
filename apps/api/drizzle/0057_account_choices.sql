CREATE TABLE "account_choices" (
	"owner_sub" text NOT NULL,
	"place" text NOT NULL,
	"app" text NOT NULL,
	"account_id" uuid,
	CONSTRAINT "account_choices_owner_sub_place_app_pk" PRIMARY KEY("owner_sub","place","app")
);
--> statement-breakpoint
ALTER TABLE "connected_apps" DROP CONSTRAINT "connected_apps_url";--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "account" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "who" text;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "used_by" text DEFAULT 'agents' NOT NULL;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD COLUMN "only_project" uuid;--> statement-breakpoint
ALTER TABLE "account_choices" ADD CONSTRAINT "account_choices_account_id_connected_apps_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."connected_apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connected_apps_url" ON "connected_apps" USING btree ("owner_sub","url");