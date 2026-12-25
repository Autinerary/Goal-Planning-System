# Setup and release runbook

Hurtle, ResourceHub and the FastAPI backend use the same Supabase project
**within an environment**. Confirm the target and release revision for all
three. This is a checklist, not evidence that a migration, configuration,
deployment or credential rotation has happened. Local settings can point to
live services. Use separate test infrastructure and synthetic data for QA.

## 1. Choose and verify database changes

The [migration collection](all_migrations.sql) currently ends at **STEP 110**.
It is neither an applied-migration ledger nor one transaction. The block
through STEP 97 commits before STEP 98. Later steps have their own transaction
boundaries or standalone statements. **Do not paste or rerun the entire file
as an upgrade.** A later failure can leave earlier changes committed.

1. Check the target's migration records and actual tables, columns, functions,
   grants and policies. Resolve any gaps before choosing the next step. For a
   new environment review [Hurtle's base schema](../database/schema.sql),
   [ResourceHub's schema and vector extension](../servicehub-mvp/lib/supabase/schema.sql)
   and [Life Stats](../database/life_stats.sql). The collection assumes
   prerequisites; it is not a complete installer for a blank database.
2. Select only missing forward changes, in dependency order. Each STEP header
   names its source. For example: Path Market starts at 04–05; Tidbits at 09,
   “What didn't work” at 11, groups at 83; Shop products at 20. Later steps
   extend them. Do not replay older definitions over newer ones.
3. Rehearse the selected changes and recovery in isolated staging. Before a
   live change obtain approval, a restorable backup and a rollback or forward
   repair plan. Record revision, target, step, operator and verification outcome
   without personal data. Confirm each result before proceeding.
4. On failure stop, determine what committed and reconcile the schema with the
   release record. Do not assume all statements can be run twice. The read-only
   [Tidbits](checks/tidbits_function_security.sql) and [stored plan](checks/user_paths_read_access.sql)
   checks cover specific database permissions, not migration completeness.

**Demo data:** only in an isolated disposable database. The [sample Shop
rows](../servicehub-mvp/scripts/2026_seed_demo_products.sql) require STEP 20.
Never seed production, mix samples with public offers, or count sample reviews,
activity or accounts as evidence. Dispose of the test database afterwards.

### Student journey: forward steps before release

- **[108 — optional mood fields](../backend/database/migrations/2026_life_stats_optional_mood.sql).**
  Confirm `public.life_stats_snapshots` exists. Before enabling the new snapshot
  writer, verify `mentality`, `happiness` and `happiness_source` allow nulls and
  the source has no default. In staging, a snapshot without a check-in should
  leave all three null. With a valid mood report, only the latter two should be
  populated, with source `checkin`. Existing historical rows are not rewritten.
  Never invent mood values to restore an old constraint.
- **[109 — generation-specific stages](../backend/database/migrations/2026_generation_stages.sql).**
  Requires reflections and the [STEP 26 function](../backend/database/migrations/2026_common_mistakes.sql).
  Check `get_common_mistakes(text, integer, integer)` and its grants. In staging,
  verify fewer than five matching reflections return nothing by default, two
  generations of the same structural stage pool, and unrelated stages stay
  separate. Only the aggregate normalizes IDs. Confirm stored plan, reflection
  and completion IDs are unchanged. Never assign ambiguous legacy ticks to a
  new plan by position or title.

### Gemini: one optional step

- **[110 — safety checks on Gemini](../backend/database/migrations/2026_google_safety_checks.sql).**
  Requires STEP 101 (`ai_safety_events`). It only widens one check constraint,
  so `checked_by` can be `google`. The backend works without it: until it is
  run, those lines are counted as `rules`.

These three steps were exercised twice in disposable PostgreSQL with synthetic
tables. That does **not** verify the historical collection or any hosted schema.

## 2. Verify configuration in the target environment

| Where | Confirm |
| --- | --- |
| Both web builds | `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the intended project. Only public values belong in `NEXT_PUBLIC_*`. Keep `SUPABASE_SERVICE_ROLE_KEY` on the server for privileged operations. |
| Cross-app links | Hurtle: `NEXT_PUBLIC_SERVICE_HUB_URL`. ResourceHub: `NEXT_PUBLIC_GOAL_PLANNING_URL`. Test sign-in handoff and a visitor opening the TMU guide without passing search text. |
| Chat | Set the FastAPI origin, without a route suffix, in **both** apps. Check the [Hurtle proxy](../frontend/app/api/assistant/chat/route.ts) and [ResourceHub proxy](../servicehub-mvp/app/api/assistant/chat/route.ts). Both read `NEXT_PUBLIC_API_URL` then `BACKEND_URL`. Set `NEXT_PUBLIC_API_URL` explicitly for Hurtle: its [build config](../frontend/next.config.js) can supply `API_URL` or localhost instead of an empty value. |
| Backend | Verify the approved [provider and model](../backend/core/model_registry.py), credentials, availability, private routing, usage budget and account settings. A web build or backend health response is not a successful model answer. |
| Mail and jobs | Review [schedules](../frontend/vercel.json) against actual hosting limits. Check `CRON_SECRET`, `RESEND_API_KEY`, `REMINDER_FROM_EMAIL`, `NEXT_PUBLIC_APP_URL` and newsletter address where applicable. Use a test sink, not live jobs, to test delivery. |

Confirm public build-time settings before building. Never print secrets or put
them in a ticket. A historical service-role exposure concern needs independent
verification by an authorized owner. If unresolved, follow the incident process
to revoke and replace affected credentials, update authorized services and
verify recovery. Ignoring or removing a file does not revoke a credential.

## 3. Verify chat and alerts before a demo

- With approval for the deployed configuration and any costs, use a QA
  account and a fictional, non-private question. Ask **Architect, Explorer,
  Scout, Observer, Engineer and Timekeeper** separately. Check the signed-in
  ResourceHub assistant too. Require a useful answer for each, not just HTTP
  success, a local suggestion or an apology. Test after idle and while warm.
  Check hosting limits against the 130-second shared backend deadline,
  140-second proxy fetch timeout and 150-second route limit.
- Verify No-AI, device-only choices, quota and care responses separately. Do
  not switch providers to make a check pass. Use a controlled staging failure,
  not a production outage, to verify a retry keeps the question without
  duplicating it in history.
- Configure the optional server-only `ASSISTANT_ALERT_WEBHOOK_URL` in **each**
  web deployment for an approved HTTPS receiver. Without it, monitor server
  logs. The [alert handler](../frontend/lib/assistantResult.ts) logs
  `assistant_unavailable` and posts a JSON `text` field with app, reason and
  status only. It rejects redirects, times out at 1.5 seconds and limits sends
  to one attempt per warm instance per five minutes, not globally.
- Confirm receipt from **both** apps, not just configuration. Check for
  `assistant_alert_delivery_failed`. Record only time, app, status and outcome;
  never prompts, Journal text, provider responses, account IDs or webhook URLs.
  Repeat a successful request after recovery. Hold the demo if availability or
  monitoring is unverified.

See [release checks](../docs/release-checks.md) and the [student pilot
handoff](../docs/student-path-pilot-2026-12.md) for the separate product and
research requirements.
