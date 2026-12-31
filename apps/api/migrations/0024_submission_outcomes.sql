DROP INDEX "submissions_problem_idx";--> statement-breakpoint
CREATE INDEX "submissions_outcome_idx" ON "submissions" USING btree ("problem_id","user_id","verdict","created_at","language","score");