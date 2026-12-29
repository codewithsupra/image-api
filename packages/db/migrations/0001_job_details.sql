ALTER TABLE "jobs" ADD COLUMN "options" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "input_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "input_format" text NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "input_bytes" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "input_width" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "input_height" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "output_key" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "output_format" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "output_bytes" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "output_width" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "output_height" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "error_message" text;