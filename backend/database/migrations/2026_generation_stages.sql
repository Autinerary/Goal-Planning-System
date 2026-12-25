-- After 2026_common_mistakes.sql. Pool the structural stage only in this
-- aggregate. Never rewrite individual reflections, progress or plan IDs.
CREATE OR REPLACE FUNCTION public.get_common_mistakes(
  p_context_id TEXT, min_samples INT DEFAULT 5, max_results INT DEFAULT 5
)
RETURNS TABLE (indicator TEXT, pct REAL, sample_size INT)
LANGUAGE SQL STABLE
AS $$
  WITH stage AS (
    SELECT '^(milestone_(g[0-9]+_[a-z]+|quality_[0-9]+)_[0-9]+)_p[0-9a-f]{32}$' AS pattern
  ), scoped AS (
    SELECT r.indicators
    FROM public.reflections r CROSS JOIN stage s
    WHERE regexp_replace(r.context_id, s.pattern, '\1') = regexp_replace(p_context_id, s.pattern, '\1')
  ), total AS (
    SELECT COUNT(*)::INT AS n FROM scoped
  ), counted AS (
    SELECT i.indicator, COUNT(*)::INT AS n
    FROM scoped CROSS JOIN LATERAL unnest(indicators) AS i(indicator)
    WHERE i.indicator IN ('task_avoidance', 'sleep_issues', 'social_withdrawal',
                          'sensory_overload', 'energy_crash', 'meal_skipping')
    GROUP BY i.indicator
  )
  SELECT c.indicator, ROUND((c.n::REAL / t.n) * 100)::REAL, t.n
  FROM counted c CROSS JOIN total t
  WHERE t.n >= min_samples
  ORDER BY c.n DESC, c.indicator
  LIMIT max_results;
$$;

GRANT EXECUTE ON FUNCTION public.get_common_mistakes(TEXT, INT, INT) TO authenticated, service_role;