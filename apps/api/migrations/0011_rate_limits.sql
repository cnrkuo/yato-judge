CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"subject" text,
	"count" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_limits_subject_idx" ON "rate_limits" USING btree ("subject");--> statement-breakpoint
CREATE INDEX "rate_limits_reset_at_idx" ON "rate_limits" USING btree ("reset_at");