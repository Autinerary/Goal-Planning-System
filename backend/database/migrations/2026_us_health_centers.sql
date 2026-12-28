-- =====================================================================
-- US health centers stay out of everybody else's searches (STEP 113)
--
-- scripts/import-health-centers.mjs adds about 16,500 health center sites from
-- the US government's public list (data.hrsa.gov), as source_type 'open_data'.
-- That is half as many places again as ResourceHub has, all in one country.
-- search_resource_page() looks at every place, so without this change a search
-- for "clinic" from Toronto would count and list them.
--
-- The function is the one from STEP 78 with one more condition: 'open_data'
-- places are left out, unless p has open_data = true and a map point. Then the
-- ones within 100 km of that point are searched too. A search for a US city or
-- state reads them another way (centersIn in servicehub-mvp/lib/supabase/queries.ts).
-- The answer also says leaves_out_open_data, which the import checks before it
-- saves anything.
--
-- Run after STEP 78, and before the import. Nothing is deleted or rewritten.
-- Safe to run twice.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.search_resource_page(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  hay CONSTANT TEXT := 'lower(coalesce(r.name, '''') || '' '' || coalesce(r.description, '''') || '' '' || coalesce(r.category, ''''))';
  w TEXT[];
  g JSONB;
  t TEXT;
  ors TEXT[];
  all_terms TEXT[] := '{}';
  score TEXT := '0';
  ord TEXT[] := '{}';
  rule JSONB;
  dir TEXT;
  lat DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lat') = 'number' THEN (p->>'lat')::double precision END;
  lng DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'lng') = 'number' THEN (p->>'lng')::double precision END;
  radius DOUBLE PRECISION := coalesce(CASE WHEN jsonb_typeof(p->'radius_km') = 'number' THEN (p->>'radius_km')::double precision END, 50);
  max_km DOUBLE PRECISION := CASE WHEN jsonb_typeof(p->'max_km') = 'number' THEN (p->>'max_km')::double precision END;
  prov TEXT := public.province_key(p->>'province');
  near_first BOOLEAN := coalesce((p->>'near_first')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL;
  lim INTEGER := least(greatest(coalesce((p->>'limit')::integer, 20), 1), 100);
  off INTEGER := least(greatest(coalesce((p->>'offset')::integer, 0), 0), 100000);
  categories TEXT[];
  ages TEXT[];
  sources TEXT[];
  cond_ids UUID[];
  allowed UUID[];
  min_price NUMERIC := CASE WHEN jsonb_typeof(p->'min_price') = 'number' THEN (p->>'min_price')::numeric END;
  max_price NUMERIC := CASE WHEN jsonb_typeof(p->'max_price') = 'number' THEN (p->>'max_price')::numeric END;
  result JSONB;

  -- A search term as the app cleans it (lib/search/words.ts): lower case,
  -- letters, digits, spaces, apostrophes, hyphens and underscores.
  clean TEXT;
BEGIN
  w := ARRAY[format('r.status = %L', CASE WHEN p->>'status' = 'pending' THEN 'pending' ELSE 'approved' END)];

  -- Text groups: each must match.
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'groups') = 'array' THEN p->'groups' ELSE '[]'::jsonb END)
  LOOP
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(g) = 'array' THEN g ELSE '[]'::jsonb END)
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
      all_terms := all_terms || clean;
    END LOOP;
    IF array_length(ors, 1) > 0 THEN
      w := w || ('(' || array_to_string(ors, ' OR ') || ')');
    END IF;
  END LOOP;

  FOR t IN SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'soft') = 'array' THEN p->'soft' ELSE '[]'::jsonb END)
  LOOP
    clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
    CONTINUE WHEN clean = '';
    all_terms := all_terms || clean;
  END LOOP;

  -- Relevance: each term in the name 10, in the description 5, as the app scores it.
  FOR t IN SELECT DISTINCT unnest(all_terms)
  LOOP
    score := score || format(' + (CASE WHEN lower(r.name) LIKE %1$L THEN 10 ELSE 0 END) + (CASE WHEN lower(coalesce(r.description, '''')) LIKE %1$L THEN 5 ELSE 0 END)', '%' || t || '%');
  END LOOP;

  IF jsonb_typeof(p->'categories') = 'array' AND jsonb_array_length(p->'categories') > 0 THEN
    SELECT array_agg(value) INTO categories FROM jsonb_array_elements_text(p->'categories');
    w := w || 'r.category ILIKE ANY ($3)'::text;
  END IF;
  IF jsonb_typeof(p->'age_ranges') = 'array' AND jsonb_array_length(p->'age_ranges') > 0 THEN
    SELECT array_agg(value) INTO ages FROM jsonb_array_elements_text(p->'age_ranges');
    w := w || 'r.age_ranges && $4'::text;
  END IF;
  IF coalesce((p->>'first_party')::boolean, false) THEN
    w := w || 'r.is_first_party'::text;
  END IF;
  IF jsonb_typeof(p->'source_types') = 'array' AND jsonb_array_length(p->'source_types') > 0 THEN
    SELECT array_agg(value) INTO sources FROM jsonb_array_elements_text(p->'source_types');
    w := w || 'r.source_type = ANY ($5)'::text;
  END IF;

  -- The US government's list of health centers (STEP 113): only around somebody who is there.
  w := w || CASE WHEN coalesce((p->>'open_data')::boolean, false) AND lat IS NOT NULL AND lng IS NOT NULL
    THEN '(r.source_type IS DISTINCT FROM ''open_data'' OR d.distance <= 100)'
    ELSE 'r.source_type IS DISTINCT FROM ''open_data''' END;

  -- Price: a place with no price is shown unless a minimum above 0 is set.
  IF min_price IS NOT NULL AND min_price > 0 THEN
    w := w || format('r.price >= %s', min_price);
    IF max_price IS NOT NULL THEN w := w || format('r.price <= %s', max_price); END IF;
  ELSIF max_price IS NOT NULL THEN
    w := w || format('(r.price IS NULL OR r.price <= %s)', max_price);
  END IF;

  -- A life area: any of its keywords.
  IF jsonb_typeof(p->'life') = 'array' AND jsonb_array_length(p->'life') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'life')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- A condition: in the place's text, or among the norms it was rated for.
  IF jsonb_typeof(p->'cond_keys') = 'array' AND jsonb_array_length(p->'cond_keys') > 0 THEN
    ors := '{}';
    FOR t IN SELECT value FROM jsonb_array_elements_text(p->'cond_keys')
    LOOP
      clean := btrim(regexp_replace(regexp_replace(lower(t), '[^[:alnum:][:space:]''_-]+', ' ', 'g'), '\s+', ' ', 'g'));
      CONTINUE WHEN clean = '';
      ors := ors || format('%s LIKE %L', hay, '%' || clean || '%');
    END LOOP;
    IF jsonb_typeof(p->'cond_ids') = 'array' AND jsonb_array_length(p->'cond_ids') > 0 THEN
      SELECT array_agg(value::uuid) INTO cond_ids FROM jsonb_array_elements_text(p->'cond_ids');
      ors := ors || 'r.id = ANY ($6)'::text;
    END IF;
    IF array_length(ors, 1) > 0 THEN w := w || ('(' || array_to_string(ors, ' OR ') || ')'); END IF;
  END IF;

  -- Narrowed by ratings. An empty list means nothing matches.
  IF jsonb_typeof(p->'allowed') = 'array' THEN
    SELECT coalesce(array_agg(value::uuid), '{}') INTO allowed FROM jsonb_array_elements_text(p->'allowed');
    w := w || 'r.id = ANY ($7)'::text;
  END IF;

  -- Tags (STEP 78): every group, any of its tags. The app adds the tags
  -- under a chosen one ("Kindergarten" finds junior and senior kindergarten).
  FOR g IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'tag_groups') = 'array' THEN p->'tag_groups' ELSE '[]'::jsonb END)
  LOOP
    IF jsonb_typeof(g) = 'array' AND jsonb_array_length(g) > 0 THEN
      w := w || format('r.tags && %L::text[]', (
        SELECT array_agg(value) FROM jsonb_array_elements_text(g) WHERE value ~ '^[a-z0-9_]{1,60}$'
      ));
    END IF;
  END LOOP;

  -- Free or paid, online or in person, and how long ago it started (STEP 78).
  IF p->>'cost_type' IN ('free', 'paid') THEN
    w := w || format('r.cost_type = %L', p->>'cost_type');
  END IF;
  IF p->>'delivery' = 'online' THEN
    w := w || 'r.delivery IN (''online'', ''both'')'::text;
  ELSIF p->>'delivery' = 'in_person' THEN
    w := w || 'r.delivery IN (''in_person'', ''both'')'::text;
  END IF;
  IF coalesce(p->>'started_after', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN
    w := w || format('coalesce(r.started_on, r.created_at::date) >= %L::date', p->>'started_after');
  END IF;

  -- Order: near first when asked, then each sort rule, then id.
  IF near_first THEN
    ord := ord || 'near_group'::text || 'CASE WHEN near_group = 1 THEN no_province::int END'::text || 'distance ASC NULLS LAST'::text;
  END IF;
  FOR rule IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'sort') = 'array' THEN p->'sort' ELSE '[{"key": "relevance", "direction": "desc"}]'::jsonb END)
  LOOP
    dir := CASE WHEN rule->>'direction' = 'asc' THEN 'ASC' ELSE 'DESC' END;
    CASE rule->>'key'
      WHEN 'cost' THEN ord := ord || ('price ' || dir || ' NULLS LAST');
      WHEN 'rating' THEN ord := ord || ('avg_rating ' || dir) || 'n DESC'::text;
      WHEN 'reviews' THEN ord := ord || ('n ' || dir);
      WHEN 'distance' THEN ord := ord || (CASE WHEN dir = 'ASC' THEN 'distance ASC NULLS LAST' ELSE 'distance DESC NULLS FIRST' END);
      WHEN 'newest' THEN ord := ord || ('created_at ' || dir);
      ELSE ord := ord || ('score ' || dir) || 'n DESC'::text;
    END CASE;
  END LOOP;
  ord := ord || 'id'::text;

  EXECUTE format($q$
    WITH s AS (
      SELECT resource_id, avg(overall_score)::double precision AS avg_rating, count(*)::int AS n
      FROM public.ratings
      GROUP BY resource_id
    ),
    m AS (
      SELECT r.id,
             (%1$s) + coalesce(s.avg_rating, 0) AS score,
             coalesce(s.avg_rating, 0) AS avg_rating,
             coalesce(s.n, 0) AS n,
             r.price,
             r.created_at,
             d.distance,
             r.geo_province IS NULL AS no_province,
             CASE
               WHEN d.distance IS NOT NULL THEN CASE WHEN d.distance <= $8 THEN 0 ELSE 2 END
               WHEN r.geo_province IS NULL THEN 1
               WHEN $9::text IS NOT NULL AND r.geo_province = $9::text THEN 1
               ELSE 2
             END AS near_group
      FROM public.resources r
      LEFT JOIN s ON s.resource_id = r.id
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN $1::double precision IS NULL OR $2::double precision IS NULL OR r.geo_lat IS NULL OR r.geo_lng IS NULL THEN NULL
          ELSE 6371 * 2 * asin(least(1, sqrt(
            power(sin(radians((r.geo_lat - $1::double precision) / 2)), 2)
            + cos(radians($1::double precision)) * cos(radians(r.geo_lat))
              * power(sin(radians((r.geo_lng - $2::double precision) / 2)), 2)
          )))
        END AS distance
      ) d
      WHERE %2$s
    ),
    k AS (
      SELECT m.*, row_number() OVER (ORDER BY %3$s) AS ord
      FROM m
      WHERE $10::double precision IS NULL OR m.distance IS NULL OR m.distance <= $10::double precision
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM k),
      'near_count', (SELECT count(*) FROM k WHERE k.near_group = 0),
      'leaves_out_open_data', true,
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', k.id, 'distance', k.distance, 'avg', k.avg_rating, 'n', k.n) ORDER BY k.ord)
        FROM k WHERE k.ord > $11 AND k.ord <= $11 + $12
      ), '[]'::jsonb)
    )
  $q$, score, array_to_string(w, ' AND '), array_to_string(ord, ', '))
  INTO result
  USING lat, lng, categories, ages, sources, cond_ids, allowed, radius, prov, max_km, off, lim;

  RETURN result;
END
$fn$;

COMMENT ON FUNCTION public.search_resource_page(JSONB) IS
  'One page of ResourceHub search results: the filters, near-first order and counts of servicehub-mvp/lib/supabase/queries.ts, done in the database. Runs with the caller''s rights (STEP 77; tags, cost, delivery and age, STEP 78; open data only near the person, STEP 113).';

GRANT EXECUTE ON FUNCTION public.search_resource_page(JSONB) TO anon, authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';
