-- ═══════════════════════════════════════════════════════════════════════════
-- VANNATAMIL NEWS — keep a copy of the Netlify feed in Supabase
--
-- Every 15 minutes the database reads https://vannatamilnews.netlify.app/api/feed
-- and saves each YouTube / Facebook / Instagram post exactly as Netlify sends it.
-- (The same data as https://vannatamil.news/api/feed. Netlify's own address is used
-- on purpose: it goes on working whatever happens to the domain.)
-- YouTube's public feed only ever lists the latest 15 videos; from here on, every
-- post that passes through is kept.
--
-- HOW TO RUN: Supabase → SQL Editor → New query → paste all of this → Run.
-- Safe to run again at any time: it never deletes saved posts.
-- No keys or passwords are needed anywhere in this file.
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

-- ── 1. The posts ──────────────────────────────────────────────────────────
create table if not exists public.social_posts (
  id            text primary key,                  -- Netlify's own id: yt_…, fb_…, ig_…
  source        text not null check (source in ('youtube','facebook','instagram')),
  type          text not null default 'text',      -- video, image, carousel, text
  video_id      text,                              -- "videoId" in the feed
  url           text not null,
  image         text not null default '',
  title         text not null default '',
  text          text not null default '',
  published_at  timestamptz,                       -- "published" in the feed
  first_seen_at timestamptz not null default now(),
  changed_at    timestamptz not null default now(),
  hidden        boolean not null default false,    -- tick this to take one post off the site
  missing_since timestamptz,                       -- when the network stopped listing it
  gone_at       timestamptz                        -- deleted or made private there: no longer shown here
);
comment on table public.social_posts is 'Copy of the Netlify feed (/api/feed), refreshed every 15 minutes by private.pull_social_feed()';

create index if not exists social_posts_newest on public.social_posts (published_at desc nulls last, id) where not hidden and gone_at is null;
create index if not exists social_posts_video  on public.social_posts (video_id) where video_id is not null;

alter table public.social_posts enable row level security;
revoke all on public.social_posts from anon, authenticated;
grant select on public.social_posts to anon, authenticated;      -- reading only: nobody can write from the website
drop policy if exists "visitors read posts that are not hidden" on public.social_posts;
create policy "visitors read posts that are not hidden" on public.social_posts
  for select to anon, authenticated using (not hidden and gone_at is null);

-- ── 2. How the last copy went (one row, shown on the newsroom page) ────────
create table if not exists public.social_sync (
  id              smallint primary key default 1 check (id = 1),
  ok              boolean,
  error           text,
  ran_at          timestamptz,                     -- last try
  ok_at           timestamptz,                     -- last success
  feed_updated_at timestamptz,                     -- "updated" in the feed
  received        integer not null default 0,
  added           integer not null default 0,
  changed         integer not null default 0,
  removed         integer not null default 0,
  total           integer not null default 0,
  sources         jsonb                            -- "sources" in the feed
);
insert into public.social_sync (id) values (1) on conflict do nothing;

alter table public.social_sync enable row level security;
revoke all on public.social_sync from anon, authenticated;
grant select on public.social_sync to authenticated;
drop policy if exists "staff read the copy status" on public.social_sync;
create policy "staff read the copy status" on public.social_sync
  for select to authenticated using ((select public.is_staff()));

-- ── 3. The copying itself ─────────────────────────────────────────────────
create schema if not exists private;               -- not reachable from the website
revoke all on schema private from public, anon, authenticated;

-- a date that cannot be read becomes "no date" instead of stopping the whole copy
create or replace function private.to_time(p text) returns timestamptz
language plpgsql stable set search_path = '' as $fn$
begin
  return nullif(p, '')::timestamptz;
exception when others then
  return null;
end $fn$;

create or replace function private.pull_social_feed(p_timeout_ms integer default 15000) returns jsonb
language plpgsql security definer set search_path = pg_catalog, extensions, pg_temp as $fn$
declare
  v_url constant text := 'https://vannatamilnews.netlify.app/api/feed';
  v_status integer;  v_body text;  v_feed jsonb;  v_error text;
  v_received integer := 0;  v_added integer := 0;  v_changed integer := 0;  v_removed integer := 0;  v_total integer := 0;
begin
  if not pg_try_advisory_xact_lock(728114015) then
    return jsonb_build_object('ok', false, 'error', 'A copy is already running');
  end if;

  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', p_timeout_ms::text);
    select h.status, h.content into v_status, v_body from extensions.http_get(v_url) h;
    if v_status is distinct from 200 then
      raise exception 'Netlify answered HTTP %', v_status;
    end if;

    begin
      v_feed := v_body::jsonb;
    exception when others then
      -- half an emoji (a text cut short) is fine for a browser but not for Postgres: drop just that
      v_feed := regexp_replace(v_body, '\\u(d[89a-f][0-9a-f]{2}|0000)', '', 'gi')::jsonb;
    end;

    if jsonb_typeof(v_feed -> 'posts') is distinct from 'array' then
      raise exception 'Netlify did not send a list of posts';
    end if;
    if jsonb_array_length(v_feed -> 'posts') = 0 then
      raise exception 'The feed is empty%', coalesce(': ' || nullif(coalesce(v_feed ->> 'error', v_feed #>> '{sources,youtube,error}'), ''), '');
    end if;

    drop table if exists pg_temp.incoming_posts;
    create temporary table incoming_posts on commit drop as
      select distinct on (x.id)
             x.id, x.source, coalesce(nullif(x.type, ''), 'text') as type, nullif(x."videoId", '') as video_id, x.url,
             coalesce(x.image, '') as image, coalesce(x.title, '') as title, coalesce(x.text, '') as text,
             private.to_time(x.published) as published_at
      from jsonb_to_recordset(v_feed -> 'posts')
           as x(id text, source text, type text, "videoId" text, url text, image text, title text, text text, published text)
      where x.id <> '' and x.source in ('youtube','facebook','instagram') and x.url ~* '^https?://'
      order by x.id;
    select count(*) into v_received from pg_temp.incoming_posts;
    if v_received = 0 then
      raise exception 'None of the posts in the feed could be used';
    end if;

    with saved as (
      insert into public.social_posts as s (id, source, type, video_id, url, image, title, text, published_at)
      select i.id, i.source, i.type, i.video_id, i.url, i.image, i.title, i.text, i.published_at from pg_temp.incoming_posts i
      on conflict (id) do update
        set source = excluded.source, type = excluded.type, video_id = excluded.video_id, url = excluded.url, image = excluded.image,
            title = excluded.title, text = excluded.text, published_at = coalesce(excluded.published_at, s.published_at),
            missing_since = null, gone_at = null, changed_at = now()
        where (s.source, s.type, s.video_id, s.url, s.image, s.title, s.text, s.published_at, s.missing_since, s.gone_at)
              is distinct from
              (excluded.source, excluded.type, excluded.video_id, excluded.url, excluded.image, excluded.title, excluded.text,
               coalesce(excluded.published_at, s.published_at), null::timestamptz, null::timestamptz)
      returning (s.xmax = 0) as is_new)
    select count(*) filter (where is_new), count(*) filter (where not is_new) into v_added, v_changed from saved;

    -- A post from the stretch of time the list covers, but not in the list, was deleted or made private.
    -- It has to stay away for an hour first: these feeds sometimes skip a post for a few minutes.
    -- The oldest fifth of the list does not count: one old post among new ones would stretch it too far.
    with listed as (
      select i.source, percentile_disc(0.2) within group (order by i.published_at) as oldest from pg_temp.incoming_posts i
      where coalesce(v_feed #>> array['sources', i.source, 'stale'], 'false') <> 'true'
      group by i.source),
    away as (
      update public.social_posts s
         set missing_since = coalesce(s.missing_since, now()),
             gone_at = case when s.missing_since <= now() - interval '1 hour' then now() end
        from listed l
       where s.source = l.source and s.gone_at is null and s.published_at > l.oldest
         and not exists (select 1 from pg_temp.incoming_posts i where i.id = s.id)
      returning s.gone_at)
    select count(*) filter (where gone_at is not null) into v_removed from away;

    select count(*) into v_total from public.social_posts s where not s.hidden and s.gone_at is null;
    update public.social_sync
       set ok = true, error = null, ran_at = now(), ok_at = now(), feed_updated_at = private.to_time(v_feed ->> 'updated'),
           received = v_received, added = v_added, changed = v_changed, removed = v_removed, total = v_total, sources = v_feed -> 'sources'
     where id = 1;
    return jsonb_build_object('ok', true, 'received', v_received, 'added', v_added, 'changed', v_changed, 'removed', v_removed, 'total', v_total);

  exception when others then
    -- nothing half-saved: everything above is undone, the saved posts stay as they were, and the reason is kept
    v_error := left(sqlerrm, 300);
  end;

  update public.social_sync set ok = false, error = v_error, ran_at = now() where id = 1;
  return jsonb_build_object('ok', false, 'error', v_error);
end $fn$;
revoke all on function private.pull_social_feed(integer) from public, anon, authenticated;
revoke all on function private.to_time(text) from public, anon, authenticated;

-- the "Copy now" button on the newsroom page: signed-in staff only
create or replace function public.sync_social_feed() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
begin
  if not public.is_staff() then
    raise exception 'Only newsroom staff can do this' using errcode = '42501';
  end if;
  return private.pull_social_feed(6000);           -- the website waits 8 seconds at most
end $fn$;
revoke all on function public.sync_social_feed() from public, anon;
grant execute on function public.sync_social_feed() to authenticated;

-- ── 4. The timer ──────────────────────────────────────────────────────────
select cron.schedule('save-netlify-feed', '*/15 * * * *', 'select private.pull_social_feed()');
select cron.schedule('tidy-cron-history', '40 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- let the website's API see the new tables straight away
notify pgrst, 'reload schema';

-- ── 5. First copy, right now. The result should say "ok": true ─────────────
select private.pull_social_feed() as result;
