-- Optional private filters and one independently consented experience per owner.
-- No client grants, including for reviewers: only the authenticated server routes
-- can access these tables. Do not join either to profiles, embeddings or analytics.
BEGIN;

CREATE TABLE IF NOT EXISTS public.private_norms (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  choices jsonb NOT NULL CHECK (jsonb_typeof(choices) = 'array'
    AND jsonb_array_length(choices) BETWEEN 1 AND 30 AND octet_length(choices::text) <= 4096),
  consented_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.path_experiences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  revision uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  story jsonb NOT NULL CHECK (jsonb_typeof(story) = 'object' AND octet_length(story::text) <= 8192
    AND story ?& ARRAY['goal','tried','helped','didntHelp','outcome','firstStep','country']),
  tags jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(tags) = 'array'
    AND jsonb_array_length(tags) <= 6 AND octet_length(tags::text) <= 1024),
  matching_consent boolean NOT NULL CHECK (matching_consent = (tags <> '[]'::jsonb)),
  consent_version smallint NOT NULL CHECK (consent_version = 1),
  consented_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))
);

ALTER TABLE public.private_norms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_experiences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_norms, public.path_experiences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.private_norms, public.path_experiences TO service_role;

-- Changing the submission invalidates a review even if a reviewer still has it open.
CREATE OR REPLACE FUNCTION public.revise_path_experience() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.revision IS DISTINCT FROM OLD.revision
     OR NEW.story IS DISTINCT FROM OLD.story OR NEW.tags IS DISTINCT FROM OLD.tags
     OR NEW.consent_version IS DISTINCT FROM OLD.consent_version THEN
    NEW.status := 'pending';
    NEW.revision := gen_random_uuid();
    NEW.consented_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.revise_path_experience() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS revise_experience ON public.path_experiences;
CREATE TRIGGER revise_experience BEFORE INSERT OR UPDATE ON public.path_experiences
  FOR EACH ROW EXECUTE FUNCTION public.revise_path_experience();

-- Keep sensitive choices out of query strings and responses. Match every selected
-- ID AND relationship, never daily impact. A small group looks like no matches.
CREATE OR REPLACE FUNCTION public.matching_path_experiences(viewer uuid)
RETURNS TABLE(story jsonb) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH filters AS (
    SELECT jsonb_agg(c.choice - 'impact') AS wanted
    FROM public.private_norms p CROSS JOIN LATERAL jsonb_array_elements(p.choices) c(choice)
    WHERE p.user_id = viewer
  ), matches AS (
    SELECT e.story, count(*) OVER () AS members
    FROM public.path_experiences e CROSS JOIN filters f
    WHERE e.user_id <> viewer AND e.status = 'approved' AND e.consent_version = 1
      AND e.matching_consent AND e.tags @> f.wanted
  )
  SELECT m.story FROM matches m WHERE m.members >= 3 LIMIT 50;
$$;
REVOKE ALL ON FUNCTION public.matching_path_experiences(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.matching_path_experiences(uuid) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';