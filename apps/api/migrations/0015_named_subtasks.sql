ALTER TABLE "problems" ADD COLUMN "subtasks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "problems" p SET "subtasks" = coalesce((
  SELECT jsonb_agg(jsonb_build_object(
    'name', 'Subtask ' || g.n,
    'points', (g.grp->>0)::numeric,
    'testcases', coalesce((
      SELECT jsonb_agg(t."name" ORDER BY t."ordinal") FROM "testcases" t
      WHERE t."problem_id" = p."id" AND t."ordinal" >= g.start AND t."ordinal" < g.start + (g.grp->>1)::int
    ), '[]'::jsonb)) ORDER BY g.n)
  FROM (
    SELECT e.grp, e.n, coalesce(sum((e.grp->>1)::int) OVER (ORDER BY e.n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS start
    FROM jsonb_array_elements(p."score_groups") WITH ORDINALITY AS e(grp, n)
  ) g
), '[]'::jsonb);
--> statement-breakpoint
ALTER TABLE "problems" DROP COLUMN "score_groups";