ALTER TABLE "settings" ADD COLUMN "speech_region" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "speech_month" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "speech_chars" integer DEFAULT 0 NOT NULL;