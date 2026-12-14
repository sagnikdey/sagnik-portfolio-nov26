-- First-party analytics + résumé campaign links. Append new migrations; never edit applied ones.
-- gen_random_uuid() is built in on PostgreSQL 13+ (Neon runs 16/17).

create table if not exists an_campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,               -- reserved forever, even after deletion
  label text not null,                     -- private company / recipient label
  role text,
  destination text not null default '/',   -- allowlisted relative path
  resume_version text not null,            -- immutable snapshot reference
  resume_sha256 text not null,
  linkedin_url text not null,
  email text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists an_sessions (
  id text primary key,                     -- random tab-session id
  campaign_id uuid references an_campaigns(id) on delete set null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  referrer_host text,
  device text not null default 'unknown',
  country text,
  region text,
  city text,
  interacted boolean not null default false,
  bot_signal text,                         -- bounded reason, never a raw user agent
  quality text not null default 'unknown', -- likely_human | likely_bot | verified_bot | unknown
  quality_reason text not null default 'Not enough evidence yet'
);

create table if not exists an_events (
  id text primary key,
  session_id text not null references an_sessions(id) on delete cascade,
  kind text not null,                      -- page | click | outbound | section
  path text not null,
  label text,
  outbound_host text,
  parent_id text,
  active_ms integer not null default 0,
  scroll_pct smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists an_events_created_idx on an_events (created_at);
create index if not exists an_events_session_idx on an_events (session_id, created_at);
create index if not exists an_sessions_campaign_idx on an_sessions (campaign_id, first_at);
create index if not exists an_sessions_first_idx on an_sessions (first_at);

create table if not exists an_meta (
  key text primary key,
  value text not null
);
insert into an_meta (key, value) values ('last_prune', '1970-01-01T00:00:00Z') on conflict do nothing;
