-- STEP 106 — the safety check's counts can include Stream (backend api/routes/stream.py: making sense of a message,
-- from the Humber FAST team's prototype; December 2026). Stream checks what's pasted and what it explains as the
-- assistant does, and records the same counts, never the words. Until this, its lines are refused
-- (ai_safety_events.surface allowed only 'assistant', 'agent' and 'journal'), so they aren't counted; nothing else
-- depends on them. Nothing else changes. Safe to run twice.
BEGIN;

ALTER TABLE public.ai_safety_events DROP CONSTRAINT IF EXISTS ai_safety_events_surface_check;
ALTER TABLE public.ai_safety_events ADD CONSTRAINT ai_safety_events_surface_check
  CHECK (surface IN ('assistant', 'agent', 'journal', 'stream'));

COMMIT;

NOTIFY pgrst, 'reload schema';
