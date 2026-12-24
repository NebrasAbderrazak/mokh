CREATE TABLE "ai_usage" (
	"user_id" uuid NOT NULL,
	"day" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_name_unique";--> statement-breakpoint
ALTER TABLE "records" ALTER COLUMN "currency" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "timezone" SET DEFAULT 'UTC';--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "accounts" jsonb;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "setup_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_user_day" ON "ai_usage" USING btree ("user_id","day");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_unique" UNIQUE("email");--> statement-breakpoint
-- Until now the app was only for Tunisia. Whoever already uses it keeps exactly what they have.
UPDATE "settings" SET "country" = 'TN', "currency" = 'TND', "timezone" = 'Africa/Tunis', "language" = 'darija', "accounts" = '["cash","d17","flouci","usdt"]'::jsonb, "setup_at" = now();
