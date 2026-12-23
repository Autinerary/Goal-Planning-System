-- ============================================================================
-- STEP 107 — backend/database/migrations/2026_island_company.sql
-- Quiet company on the island (December 2026; docs/island-2026-12.md): your friends' hares on their own islands,
-- seen only when you have both said yes, with cheers and no chat.
--
-- Paste it any time. Nothing in the app uses it until the island's quiet company is built, so nobody sees a change
-- when it goes in. Run after STEP 66 (it uses check_people_pair, connected_pair and blocked_pair). Safe to run twice.
--
-- 1. island_company: who you'd keep company with. Your row (you, them) says "they may see my hare on my island and
--    send me cheers". Only with someone a connection links you to (any kind, accepted) and where neither of you has
--    blocked the other (check_people_pair, STEP 66). You see each other only when you have both chosen each other.
--    Nobody is told that someone chose them, and only you can read your choices.
-- 2. island_presence: whether you are on your island now, today or earlier, and your character's look if you share
--    it (the same choices as setup's Character step, so no free text). There is a row only while you have chosen
--    someone: choose nobody and it is deleted. Written only by island_here() and island_quiet().
--    island_quiet(TRUE) hides you from everyone you chose, and them from you, without forgetting your choices.
-- 3. island_company_now(): the people keeping you company, with their name, picture and look, and whether they are
--    on their island now (the last 5 minutes), today or earlier. Never the exact time.
-- 4. island_cheers: a cheer is one of five kinds (wave, cheer, proud, keep_going, rest_well) and has no text. Only
--    between two people who chose each other and neither of whom has gone quiet. At most 20 a day to one person and
--    100 an hour in all. Only the two people can read a cheer; the person it was sent to marks theirs seen
--    (island_cheers_seen()). Cheers are deleted after 30 days.
-- 5. When a connection ends, or one person blocks the other (block_user), their choices of each other and the cheers
--    between them are deleted, so being connected again starts from no.
-- ============================================================================
BEGIN;

-- 1. Who you'd keep company with ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.island_company (
  owner_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id  UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CONSTRAINT island_company_not_self CHECK (owner_id <> friend_id)
);

CREATE INDEX IF NOT EXISTS island_company_friend_idx ON public.island_company (friend_id);

COMMENT ON TABLE public.island_company IS
  'Quiet company (STEP 107): owner_id lets friend_id see their hare on their island and send them cheers. Seen only when both have chosen each other. Only the owner can read their rows.';

-- 2. Whether you're on your island, and your character's look ---------------------
-- The look is setup's character (frontend/lib/avatar.ts): these six choices, each an id like "shortCurly" or a colour
-- like "724133". Nothing else, so it can't carry a message.
CREATE OR REPLACE FUNCTION public.island_look_ok(look JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN look IS NULL THEN TRUE
    WHEN jsonb_typeof(look) <> 'object' THEN FALSE
    ELSE NOT EXISTS (
      SELECT 1
        FROM jsonb_each(look) AS e(k, v)
       WHERE e.k NOT IN ('hairStyle', 'hairColor', 'skinColor', 'accessory', 'facialHair', 'clothing')
          OR jsonb_typeof(e.v) <> 'string'
          OR (e.v #>> '{}') !~ '^[A-Za-z0-9]{1,32}$'
    )
  END
$$;

REVOKE ALL ON FUNCTION public.island_look_ok(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.island_look_ok(JSONB) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.island_presence (
  user_id      UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  hidden       BOOLEAN     NOT NULL DEFAULT FALSE,
  look         JSONB,
  CONSTRAINT island_presence_look_check CHECK (public.island_look_ok(look))
);

COMMENT ON TABLE public.island_presence IS
  'Quiet company (STEP 107): when someone was last on their island, whether they have gone quiet, and the character look they share. A row exists only while they have chosen someone in island_company. Written only by island_here() and island_quiet().';

-- 3. Cheers ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.island_cheers (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at     TIMESTAMPTZ,
  CONSTRAINT island_cheers_not_self CHECK (sender_id <> receiver_id),
  CONSTRAINT island_cheers_kind_check CHECK (kind IN ('wave', 'cheer', 'proud', 'keep_going', 'rest_well'))
);

CREATE INDEX IF NOT EXISTS island_cheers_receiver_idx ON public.island_cheers (receiver_id, created_at DESC);
CREATE INDEX IF NOT EXISTS island_cheers_sender_idx ON public.island_cheers (sender_id, receiver_id, created_at DESC);

COMMENT ON TABLE public.island_cheers IS
  'Quiet company (STEP 107): a cheer from one hare to another, one of five kinds, with no text. Only between two people keeping each other company. Deleted after 30 days.';

-- 4. Are two people keeping each other company? -----------------------------------
-- Both chose each other, both are using it and neither has gone quiet, they are still connected, and neither has
-- blocked the other.
CREATE OR REPLACE FUNCTION public.island_company_pair(a UUID, b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    a <> b
    AND EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = a AND friend_id = b)
    AND EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = b AND friend_id = a)
    AND EXISTS (SELECT 1 FROM public.island_presence WHERE user_id = a AND NOT hidden)
    AND EXISTS (SELECT 1 FROM public.island_presence WHERE user_id = b AND NOT hidden)
    AND public.connected_pair(a, b)
    AND NOT public.blocked_pair(a, b),
    FALSE)
$$;

REVOKE ALL ON FUNCTION public.island_company_pair(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Forget everything between two people (a connection ended, or a block).
CREATE OR REPLACE FUNCTION public.island_company_forget(a UUID, b UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.island_company
   WHERE (owner_id = a AND friend_id = b) OR (owner_id = b AND friend_id = a);
  DELETE FROM public.island_cheers
   WHERE (sender_id = a AND receiver_id = b) OR (sender_id = b AND receiver_id = a);
$$;

REVOKE ALL ON FUNCTION public.island_company_forget(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 5. Choosing someone ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_new_island_company()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_people_pair(NEW.owner_id, NEW.friend_id);
  IF (SELECT count(*) FROM public.island_company WHERE owner_id = NEW.owner_id) >= 500 THEN
    RAISE EXCEPTION 'You have chosen as many people as you can' USING ERRCODE = 'P0001', HINT = 'too_many';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.check_new_island_company() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_check_new_island_company ON public.island_company;
CREATE TRIGGER trg_check_new_island_company
  BEFORE INSERT ON public.island_company
  FOR EACH ROW EXECUTE FUNCTION public.check_new_island_company();

-- Your presence row comes with your first choice and goes with your last.
CREATE OR REPLACE FUNCTION public.island_company_presence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.island_presence (user_id) VALUES (NEW.owner_id) ON CONFLICT (user_id) DO NOTHING;
  ELSIF NOT EXISTS (SELECT 1 FROM public.island_company WHERE owner_id = OLD.owner_id) THEN
    DELETE FROM public.island_presence WHERE user_id = OLD.owner_id;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_presence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_presence ON public.island_company;
CREATE TRIGGER trg_island_company_presence
  AFTER INSERT OR DELETE ON public.island_company
  FOR EACH ROW EXECUTE FUNCTION public.island_company_presence();

-- 6. A connection that ends, or a block, forgets the pair -------------------------
CREATE OR REPLACE FUNCTION public.island_company_on_connection_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.target_user_id IS NOT NULL AND NOT public.connected_pair(OLD.owner_id, OLD.target_user_id) THEN
    PERFORM public.island_company_forget(OLD.owner_id, OLD.target_user_id);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_on_connection_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_connection ON public.social_connections;
CREATE TRIGGER trg_island_company_connection
  AFTER DELETE OR UPDATE OF status, target_user_id ON public.social_connections
  FOR EACH ROW EXECUTE FUNCTION public.island_company_on_connection_change();

CREATE OR REPLACE FUNCTION public.island_company_on_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.island_company_forget(NEW.blocker_id, NEW.blocked_id);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.island_company_on_block() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_island_company_block ON public.user_blocks;
CREATE TRIGGER trg_island_company_block
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.island_company_on_block();

-- 7. Sending a cheer ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_new_island_cheer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.island_company_pair(NEW.sender_id, NEW.receiver_id) THEN
    RAISE EXCEPTION 'Only with someone keeping you company' USING ERRCODE = 'P0001', HINT = 'not_company';
  END IF;
  IF (SELECT count(*) FROM public.island_cheers
       WHERE sender_id = NEW.sender_id AND receiver_id = NEW.receiver_id
         AND created_at > now() - interval '1 day') >= 20
     OR (SELECT count(*) FROM public.island_cheers
          WHERE sender_id = NEW.sender_id AND created_at > now() - interval '1 hour') >= 100 THEN
    RAISE EXCEPTION 'Slow down' USING ERRCODE = 'P0001', HINT = 'slow_down';
  END IF;
  -- Cheers last 30 days.
  DELETE FROM public.island_cheers
   WHERE (receiver_id = NEW.receiver_id OR sender_id = NEW.sender_id)
     AND created_at < now() - interval '30 days';
  NEW.created_at := now();
  NEW.seen_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.check_new_island_cheer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_check_new_island_cheer ON public.island_cheers;
CREATE TRIGGER trg_check_new_island_cheer
  BEFORE INSERT ON public.island_cheers
  FOR EACH ROW EXECUTE FUNCTION public.check_new_island_cheer();

-- 8. Who may read and write what ----------------------------------------------------
ALTER TABLE public.island_company ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.island_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.island_cheers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "island_company_read_own" ON public.island_company;
CREATE POLICY "island_company_read_own" ON public.island_company
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_company_choose_as_self" ON public.island_company;
CREATE POLICY "island_company_choose_as_self" ON public.island_company
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_company_unchoose_own" ON public.island_company;
CREATE POLICY "island_company_unchoose_own" ON public.island_company
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "island_presence_read_own" ON public.island_presence;
CREATE POLICY "island_presence_read_own" ON public.island_presence
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "island_cheers_read_own" ON public.island_cheers;
CREATE POLICY "island_cheers_read_own" ON public.island_cheers
  FOR SELECT TO authenticated
  USING (auth.uid() IN (sender_id, receiver_id));

DROP POLICY IF EXISTS "island_cheers_send_as_self" ON public.island_cheers;
CREATE POLICY "island_cheers_send_as_self" ON public.island_cheers
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid());

REVOKE ALL ON public.island_company, public.island_presence, public.island_cheers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.island_company TO authenticated;
GRANT SELECT ON public.island_presence TO authenticated;
GRANT SELECT, INSERT ON public.island_cheers TO authenticated;

-- 9. What the island calls ----------------------------------------------------------
-- While the island is open: "I'm here", and optionally the look to share ('{}' stops sharing it). Answers 'here',
-- 'quiet' (gone quiet: nothing is recorded) or 'off' (nobody chosen yet: nothing is recorded).
CREATE OR REPLACE FUNCTION public.island_here(my_look JSONB DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  quiet BOOLEAN;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF my_look IS NOT NULL AND NOT public.island_look_ok(my_look) THEN
    RAISE EXCEPTION 'That look is not one of the character choices' USING ERRCODE = '22023', HINT = 'bad_look';
  END IF;
  SELECT p.hidden INTO quiet FROM public.island_presence p WHERE p.user_id = me;
  IF NOT FOUND THEN
    RETURN 'off';
  END IF;
  IF quiet THEN
    RETURN 'quiet';
  END IF;
  UPDATE public.island_presence p
     SET last_seen_at = now(),
         look = CASE WHEN my_look IS NULL THEN p.look WHEN my_look = '{}'::jsonb THEN NULL ELSE my_look END
   WHERE p.user_id = me;
  RETURN 'here';
END;
$$;

COMMENT ON FUNCTION public.island_here(JSONB) IS
  'Quiet company (STEP 107): the island says the signed-in person is on it, now, and optionally the character look they share. Answers here, quiet or off.';

-- Go quiet (TRUE) or come back (FALSE), without forgetting who you chose. Answers 'quiet', 'here' or 'off'.
CREATE OR REPLACE FUNCTION public.island_quiet(go_quiet BOOLEAN)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  UPDATE public.island_presence p
     SET hidden = coalesce(go_quiet, TRUE),
         last_seen_at = CASE WHEN coalesce(go_quiet, TRUE) THEN p.last_seen_at ELSE now() END
   WHERE p.user_id = me;
  IF NOT FOUND THEN
    RETURN 'off';
  END IF;
  RETURN CASE WHEN coalesce(go_quiet, TRUE) THEN 'quiet' ELSE 'here' END;
END;
$$;

COMMENT ON FUNCTION public.island_quiet(BOOLEAN) IS
  'Quiet company (STEP 107): hide from everyone you chose, and them from you (TRUE), or come back (FALSE). Your choices are kept.';

-- The people keeping you company: name, picture, look, and now / today / earlier. Empty while you've gone quiet.
CREATE OR REPLACE FUNCTION public.island_company_now()
RETURNS TABLE (friend_id UUID, name TEXT, avatar_emoji TEXT, avatar_url TEXT, look JSONB, seen TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.friend_id,
         coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.full_name), ''), 'A friend'),
         pr.avatar_emoji,
         pr.avatar_url,
         fp.look,
         CASE WHEN fp.last_seen_at > now() - interval '5 minutes' THEN 'now'
              WHEN fp.last_seen_at > now() - interval '1 day' THEN 'today'
              ELSE 'earlier' END
    FROM public.island_company c
    JOIN public.island_presence fp ON fp.user_id = c.friend_id
    LEFT JOIN public.profiles pr ON pr.id = c.friend_id
   WHERE c.owner_id = auth.uid()
     AND public.island_company_pair(c.owner_id, c.friend_id)
   ORDER BY (fp.last_seen_at > now() - interval '5 minutes') DESC,
            (fp.last_seen_at > now() - interval '1 day') DESC,
            2
$$;

COMMENT ON FUNCTION public.island_company_now() IS
  'Quiet company (STEP 107): the people keeping the signed-in person company (both chose each other, neither quiet), with name, picture, look and whether they are on their island now, today or earlier.';

-- Mark the cheers you were sent as seen (and let go of any older than 30 days). Answers how many were new.
CREATE OR REPLACE FUNCTION public.island_cheers_seen()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  n INTEGER;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  DELETE FROM public.island_cheers
   WHERE (receiver_id = me OR sender_id = me) AND created_at < now() - interval '30 days';
  UPDATE public.island_cheers SET seen_at = now() WHERE receiver_id = me AND seen_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

COMMENT ON FUNCTION public.island_cheers_seen() IS
  'Quiet company (STEP 107): marks the cheers sent to the signed-in person as seen, and deletes their cheers older than 30 days.';

REVOKE ALL ON FUNCTION public.island_here(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_quiet(BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_company_now() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.island_cheers_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.island_here(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_quiet(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_company_now() TO authenticated;
GRANT EXECUTE ON FUNCTION public.island_cheers_seen() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
