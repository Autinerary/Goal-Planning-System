-- The safety check's counts can say the check ran on Google's Gemini (checked_by 'google'), which answers for the app
-- since 25 December 2026 (docs/ai-moderation.md). Until this is run, those lines are counted as 'rules'
-- (backend/core/moderation.py, _older), so nothing is lost. Safe to run twice.
BEGIN;

ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_checked_by_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_checked_by_check
  CHECK (checked_by IN ('google', 'openai', 'device', 'rules', 'unavailable'));

COMMIT;

NOTIFY pgrst, 'reload schema';
