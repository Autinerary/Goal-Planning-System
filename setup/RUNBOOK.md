# Setup and release runbook

Hurtle, ResourceHub and the FastAPI backend use the same Supabase project
**within an environment**. Confirm the target and release revision for all
three. This is a checklist, not evidence that a migration, configuration,
deployment or credential rotation has happened. Local settings can point to
live services. Use separate test infrastructure and synthetic data for QA.

## 1. Choose and verify database changes

The [migration collection](all_migrations.sql) currently ends at **STEP 113**.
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

### Private filters and first-person experiences

- **[111 — private paths](../backend/database/migrations/2026_private_paths.sql).** Requires Supabase auth, server-only service access in both apps and the protected STEP 68 admin check. No direct browser grants. Review privacy, deletion, incident reporting and human review capacity before enabling collection. Keep private request/response bodies out of logs, session replay, translation, AI and analytics. Restrict backups.
- In staging, use three synthetic adult authors, a separate reader and an independent authorized reviewer. Verify one account cannot read or change another’s filters. A submitted experience is pending until the reviewer checks the story, country and any expressly allowed matching tags. Reject identifiers, unique combinations, unsafe guidance, unsupported provider claims or unclear permission. Check that two matching approvals are insufficient, that all three authors must allow matching, and that the choice and the relationship must both agree. A reader picks up to three of their saved choices. With fewer than three stories sharing all of them, stories sharing at least two are shown, then at least one, always with the same number for every story. The reader’s own story never counts. Editing requires fresh permission and review. Withdrawal must remove future listings and matches. Full restart removes both records; backups must never restore consent or approval. Account deletion cascades via `auth.users`. No production sample stories.

### US health centers

- **[113 — US health centers](../backend/database/migrations/2026_us_health_centers.sql).** Replaces STEP 78's `search_resource_page()` with one more condition, so places with `source_type = 'open_data'` are only searched around somebody who is there. Run it after STEP 78 and **before** the import below. Safe to run twice. Nothing is deleted.
- **The import, in this order:** deploy both web apps and the backend; run STEP 113; `node scripts/import-health-centers.mjs` (a dry run: it counts and saves nothing); have the owner read the counts; `--apply` (saves everything as pending); `--publish`. `--apply` stops by itself when STEP 113 is missing. The list comes from HRSA, part of the US government, and changes daily. Running it again adds new sites and leaves the saved ones as they are. It does not close ones that have closed since.
- **What a listing says.** Its name, address, phone, website and source, and "Fees based on income, ask first", because the law asks this of every one of them. Never free, autism-friendly, reviewed or recommended: nobody here has checked.
- **To hide them again:** `UPDATE public.resources SET status = 'rejected' WHERE import_batch = 'us-health-centers-2026-12';`

### Optional signup pricing research

- **[112 — signup price interest](../backend/database/migrations/2026_signup_price_interest.sql).** Standalone after Supabase auth and roles. Confirm `auth.users` cascade, RLS on, no public or browser grants, and only select/insert/delete for `service_role`. The database supplies the consent timestamp. STEPs 111 and 112 were each rehearsed twice with synthetic data in disposable PostgreSQL, **not** applied or verified on a host.
- **Leave off until the owner approves collection.** Get study, privacy, consent wording, data access, jurisdiction, logging exclusions and retention/deletion approval first. The flag is build-wide, not country-specific. Restrict the build to the approved audience or leave off. Do not capture request/response bodies, headers with account IDs, form values or session replay. No new tracking.
- After approval and STEP 112 verification, set `NEXT_PUBLIC_SIGNUP_PRICE_RESEARCH=on` on the **Hurtle** web project only and rebuild it. Both payments and paywall must already be **off**. ResourceHub redirects signup to Hurtle. Confirm the default is “Prefer not to answer”, $5/$10/$20 USD per month and “I wouldn’t pay” each need separate permission, and skipping never submits a zero. No checkout or billing changes. To stop collection remove the flag and rebuild; verify the question is gone and owner read, export and withdrawal still work.
- In isolated staging test email and new Google registration, the 24-hour account window, underage/managed and older-account exclusions, empty, refused, zero and each USD amount with and without explicit permission. One answer only. A slow, rejected or unavailable save must not interrupt account creation. Verify no new checkout or entitlement. Switch accounts; check Settings, export, withdrawal, progress preservation, full restart, no restoration from backup and account deletion. Keep QA rows out of research.

### Optional sourced search

Off until ResourceHub has all three: `RESOURCEHUB_OUTSIDE_SEARCH=on`, a server-only `GOOGLE_VERTEX_API_KEY`, and a server-only `GOOGLE_OUTSIDE_SEARCH_KEY`.

- **Its own key, in its own Google project.** Restrict it to the Places API (New) and nothing else. Use neither the browser's map key nor `GOOGLE_PLACES_API_KEY`, which belongs to the Google ratings (`GOOGLE_RATINGS`). A daily limit at Google counts for a whole project, so the ratings' project would lend this search its budget, and this search's limits would switch the ratings off.
- **The cost cap goes on first.** Each search is billed as Text Search Pro: 5,000 free a month, then US$32 per 1,000 (checked 27 December 2026). Before the key is used, set a daily quota at Google of **60 text searches** for the project, and zero for every other Places method. The free 5,000 are shared by all projects on the billing account, and the ratings use the same price band, up to 100 a day (`GOOGLE_RATINGS_DAILY_CAP`). Together that is at most 4,960 in a month of 31 days. When Google says the limit is reached, people are told to try again tomorrow. Nothing else depends on it.
- **Who can use it.** A signed-in adult who agrees to each search, three times a minute at most. Under-18 accounts, No-AI mode and device-only AI never reach it. Never send raw profiles or private choices.
- **Where it isn't offered.** Google's Maps terms exclude China, Cuba, Iran, North Korea, Syria and Vietnam. That list is `NOT_OFFERED` in `servicehub-mvp/lib/search/outside.ts`. The terms also exclude Crimea, Donetsk and Luhansk. Those are regions, not countries, so the list does not cover them. Check it all against Google's page when the terms change.
- **What people see.** Up to five places in the chosen country, in Google's order. Each has the town and region Google gives, because some can be outside the town asked for. Closed places are left out. Results are marked unchecked, with "Google Maps" beside each one in plain, untranslated text. They are never saved or added to the directory.
- **To turn it off:** remove the flag and redeploy ResourceHub.

## 2. Verify configuration in the target environment

| Where | Confirm |
| --- | --- |
| Both web builds | `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the intended project. Only public values belong in `NEXT_PUBLIC_*`. Keep `SUPABASE_SERVICE_ROLE_KEY` on the server for privileged operations. |
| Cross-app links | Hurtle: `NEXT_PUBLIC_SERVICE_HUB_URL`. ResourceHub: `NEXT_PUBLIC_GOAL_PLANNING_URL`. Test sign-in handoff and a visitor opening the TMU guide without passing search text. |
| Chat | Set the HTTPS FastAPI origin in **both** projects. [Hurtle](../frontend/app/api/assistant/chat/route.ts) needs `NEXT_PUBLIC_API_URL` at build time. [ResourceHub](../servicehub-mvp/app/api/assistant/chat/route.ts) reads `BACKEND_URL`, then `NEXT_PUBLIC_API_URL`, then `API_URL`. Only the production Vercel project with `VERCEL_PROJECT_PRODUCTION_URL=servicehub-six.vercel.app` defaults to the documented Render origin when none is set. No preview or fork should depend on that default. No redirects. |
| Backend | Verify the approved [provider and model](../backend/core/model_registry.py), credentials, availability, private routing, usage budget and account settings. A web build or backend health response is not a successful model answer. |
| Mail and jobs | Review [schedules](../frontend/vercel.json) against actual hosting limits. Check `CRON_SECRET`, `RESEND_API_KEY`, `REMINDER_FROM_EMAIL`, `NEXT_PUBLIC_APP_URL` and newsletter address where applicable. Use a test sink, not live jobs, to test delivery. |

Confirm public build-time settings before building. Never print secrets or put
them in a ticket. A historical service-role exposure concern needs independent
verification by an authorized owner. If unresolved, follow the incident process
to revoke and replace affected credentials, update authorized services and
verify recovery. Ignoring or removing a file does not revoke a credential.

## 3. Verify chat and alerts before a demo

- Check the [Vertex deployment and meter](../docs/gemini.md). The server-side Vertex key in ResourceHub powers search, not its chat proxy. For a 503 inspect the sanitized `assistant_unavailable` category: configuration (origin), connection (transport), upstream (check Render), or no_reply. A token allowance warning is not a Google credit alert; set and test the provider's own billing notifications separately.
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
