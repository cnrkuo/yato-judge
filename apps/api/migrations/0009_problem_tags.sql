ALTER TABLE "problems" ADD COLUMN "tags" varchar(40)[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "problems_tags_idx" ON "problems" USING gin ("tags");