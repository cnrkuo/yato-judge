DROP TABLE "contest_sightings" CASCADE;--> statement-breakpoint
DROP TABLE "username_changes" CASCADE;--> statement-breakpoint
ALTER TABLE "contest_users" DROP COLUMN "host";--> statement-breakpoint
ALTER TABLE "contests" DROP COLUMN "lab_networks";