UPDATE "contests" c SET "languages" = coalesce((
  SELECT array_agg(f.family ORDER BY array_position(ARRAY['cpp','c','java','python']::varchar[], f.family))
  FROM (
    SELECT DISTINCT CASE l
      WHEN 'cpp' THEN 'cpp' WHEN 'cpp23' THEN 'cpp' WHEN 'clang-cpp17' THEN 'cpp' WHEN 'clang-cpp23' THEN 'cpp'
      WHEN 'c' THEN 'c' WHEN 'clang-c' THEN 'c'
      WHEN 'java' THEN 'java' WHEN 'java25' THEN 'java'
      WHEN 'py3' THEN 'python' WHEN 'pypy3' THEN 'python'
    END::varchar AS family
    FROM unnest(c."languages") AS l
  ) f
  WHERE f.family IS NOT NULL
), '{}');
