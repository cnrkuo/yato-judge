CREATE TABLE "contest_sightings" (
	"contest_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"address" varchar(45) NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "contest_sightings_contest_id_user_id_address_pk" PRIMARY KEY("contest_id","user_id","address")
);
--> statement-breakpoint
ALTER TABLE "contest_users" ADD COLUMN "host" integer;--> statement-breakpoint
ALTER TABLE "contests" ADD COLUMN "lab_networks" varchar(64)[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "contest_sightings" ADD CONSTRAINT "contest_sightings_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_sightings" ADD CONSTRAINT "contest_sightings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;