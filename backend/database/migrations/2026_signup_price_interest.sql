-- Optional Hurtle signup research, not billing or a subscription.
-- One volunteered answer per account. No row for a skip or missing consent.
BEGIN;

CREATE TABLE IF NOT EXISTS public.signup_price_interest (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_usd smallint NOT NULL CHECK (monthly_usd IN (0, 5, 10, 20)),
  consent_version smallint NOT NULL CHECK (consent_version = 1),
  consented_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.signup_price_interest.monthly_usd IS
  'V1: highest listed monthly Hurtle price considered in USD. Zero means explicitly would not pay. Not a purchase.';
ALTER TABLE public.signup_price_interest ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signup_price_interest FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON TABLE public.signup_price_interest TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';