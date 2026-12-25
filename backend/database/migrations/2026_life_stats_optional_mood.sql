-- Apply before releasing the activity-only Life Stats display. Retain older
-- snapshots for exports. No placeholder zero or inferred mood on new rows.
alter table public.life_stats_snapshots
  alter column mentality drop not null,
  alter column happiness drop not null,
  alter column happiness_source drop not null,
  alter column happiness_source drop default;