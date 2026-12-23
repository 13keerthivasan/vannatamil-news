-- ═══════════════════════════════════════════════════════════════════════════
-- VANNATAMIL NEWS — the newsroom database, complete, for a new Supabase project
--
-- HOW TO RUN: 1. Change the address at the very end to the owner's own.
--             2. Supabase → SQL Editor → New query → paste all of this → Run.
--             3. Do the same with save-netlify-feed.sql.
--             4. Authentication → Users → Add user: the owner's address and a password, "Auto confirm" ticked.
-- Everybody else is added on the website itself: Newsroom → Team.
--
-- Every rule below is enforced by the database, not by the website. The key in the
-- website is public and opens nothing but published stories and the site's settings.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Tables ─────────────────────────────────────────────────────────────

-- who may have an account at all, and which role it gets
create table public.admin_emails (
  email      text primary key,
  role       text not null default 'editor' check (role in ('god','admin','editor')),
  note       text,
  created_at timestamptz not null default now()
);
create unique index one_god on public.admin_emails ((true)) where role = 'god';
comment on table public.admin_emails is 'The team list. Only admins can read it; changes go through the team_* functions.';

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  full_name  text,
  role       text not null default 'viewer' check (role in ('god','admin','editor','viewer')),
  created_at timestamptz not null default now()
);

create table public.articles (
  id           uuid primary key default gen_random_uuid(),
  slug         text unique not null,
  category     text not null check (category in ('tamil-nadu','district','business','technology','sports','entertainment')),
  title_ta     text not null,
  title_en     text,
  dek_ta       text,
  dek_en       text,
  body_ta      text,
  body_en      text,
  quote_ta     text,
  quote_en     text,
  place_ta     text,
  place_en     text,
  hero_url     text,
  video_id     text,
  tags         text[] not null default '{}',
  is_lead      boolean not null default false,
  status       text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  author_id    uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index articles_live_idx     on public.articles (published_at desc) where status = 'published';
create index articles_category_idx on public.articles (category, published_at desc);
create index articles_author_idx   on public.articles (author_id);

-- e-paper, pinned live stream and the two ads: changed on the website, never in its code
create table public.settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.settings (key, value) values
  ('site', '{"epaper_url":"","epaper_date":"","live_video_id":"","ad_leaderboard":null,"ad_sidebar":null}'::jsonb);

-- ── 2. Who is asking? ─────────────────────────────────────────────────────

create function public.my_role() returns text language sql stable security definer set search_path = '' as $fn$
  select role from public.profiles where id = (select auth.uid());
$fn$;
create function public.is_staff() returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('god','admin','editor'));
$fn$;
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('god','admin'));
$fn$;
create function public.is_god() returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'god');
$fn$;

-- ── 3. The team ───────────────────────────────────────────────────────────

-- an account is only created for an address on the team list, with the role written there
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $fn$
declare r text;
begin
  select role into r from public.admin_emails where lower(email) = lower(new.email);
  if r is null then
    raise exception 'This site does not accept public signups.';
  end if;
  insert into public.profiles (id, email, role) values (new.id, new.email, r);
  return new;
end $fn$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- accounts follow the list: a changed role applies at once, a removed person loses access at once
create function public.sync_team_role() returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  if tg_op = 'DELETE' then
    update public.profiles set role = 'viewer' where lower(email) = lower(old.email);
    return old;
  end if;
  new.email := lower(trim(new.email));
  update public.profiles set role = new.role where lower(email) = new.email;
  return new;
end $fn$;
create trigger admin_emails_sync   before insert or update on public.admin_emails for each row execute function public.sync_team_role();
create trigger admin_emails_unsync after delete            on public.admin_emails for each row execute function public.sync_team_role();

-- the owner may act on everyone except themselves; admins on editors only
create function public.team_can_manage(p_email text) returns boolean language plpgsql stable security definer set search_path = '' as $fn$
declare me text := public.my_role(); myemail text; target text;
begin
  select lower(email) into myemail from public.profiles where id = (select auth.uid());
  select role into target from public.admin_emails where email = lower(trim(p_email));
  if target is null or lower(trim(p_email)) = myemail or target = 'god' then return false; end if;
  return coalesce(me = 'god' or (me = 'admin' and target = 'editor'), false);
end $fn$;

create function public.team_add(p_email text, p_role text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $fn$
declare e text := lower(trim(p_email));
begin
  if not public.is_admin() then raise exception 'Only admins can add people.'; end if;
  if p_role is null or p_role not in ('admin','editor') then raise exception 'Role must be admin or editor.'; end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address is not valid.'; end if;
  if exists (select 1 from public.admin_emails where email = e) then raise exception 'This person is already on the team.'; end if;
  insert into public.admin_emails (email, role, note) values (e, p_role, nullif(trim(p_note), ''));
end $fn$;

create function public.team_set_role(p_email text, p_role text) returns void language plpgsql security definer set search_path = '' as $fn$
declare e text := lower(trim(p_email)); target text; me text := public.my_role();
begin
  if p_role is null or p_role not in ('admin','editor') then raise exception 'Role must be admin or editor.'; end if;
  select role into target from public.admin_emails where email = e;
  if target is null then raise exception 'Not on the team.'; end if;
  if (me = 'god' and public.team_can_manage(e)) or (me = 'admin' and target = 'editor' and p_role = 'admin') then
    update public.admin_emails set role = p_role where email = e;
  else
    raise exception 'You do not have permission to change this person''s role.';
  end if;
end $fn$;

create function public.team_remove(p_email text) returns void language plpgsql security definer set search_path = '' as $fn$
declare e text := lower(trim(p_email));
begin
  if not public.team_can_manage(e) then raise exception 'You do not have permission to remove this person.'; end if;
  delete from public.admin_emails where email = e;
end $fn$;

create function public.team_transfer_god(p_email text) returns void language plpgsql security definer set search_path = '' as $fn$
declare e text := lower(trim(p_email)); myemail text;
begin
  if not public.is_god() then raise exception 'Only the god admin can hand over this role.'; end if;
  select lower(email) into myemail from public.profiles where id = (select auth.uid());
  if e = myemail then raise exception 'You already hold this role.'; end if;
  if not exists (select 1 from public.admin_emails where email = e) then raise exception 'Not on the team.'; end if;
  if not exists (select 1 from public.profiles where lower(email) = e) then raise exception 'They must sign in once before they can receive this role.'; end if;
  update public.admin_emails set role = 'admin' where email = myemail;
  update public.admin_emails set role = 'god' where email = e;
end $fn$;

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $fn$
begin new.updated_at = now(); return new; end $fn$;
create trigger articles_touch before update on public.articles for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

-- ── 4. Who may do what ────────────────────────────────────────────────────

alter table public.admin_emails enable row level security;
alter table public.profiles     enable row level security;
alter table public.articles     enable row level security;
alter table public.settings     enable row level security;

revoke all on public.admin_emails, public.profiles, public.articles, public.settings from anon, authenticated;
grant select                         on public.articles, public.settings      to anon;
grant select, insert, update, delete on public.articles                       to authenticated;
grant select, insert, update         on public.settings                       to authenticated;
grant select                         on public.profiles, public.admin_emails  to authenticated;
grant all on public.admin_emails, public.profiles, public.articles, public.settings to service_role;

-- readers get published stories only: a draft is never handed out, not even with the website's key
create policy articles_read_public on public.articles for select to anon          using (status = 'published');
create policy articles_read_staff  on public.articles for select to authenticated using (status = 'published' or (select public.is_staff()));
create policy articles_insert      on public.articles for insert to authenticated with check ((select public.is_staff()));
create policy articles_update      on public.articles for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy articles_delete      on public.articles for delete to authenticated using ((select public.is_staff()));

create policy settings_read        on public.settings for select to anon, authenticated using (true);
create policy settings_insert      on public.settings for insert to authenticated with check ((select public.is_staff()));
create policy settings_update      on public.settings for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

create policy profiles_read        on public.profiles     for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));
create policy team_read            on public.admin_emails for select to authenticated using ((select public.is_admin()));

revoke all on function public.my_role(), public.is_staff(), public.is_admin(), public.is_god(), public.team_can_manage(text),
  public.team_add(text,text,text), public.team_set_role(text,text), public.team_remove(text), public.team_transfer_god(text),
  public.handle_new_user(), public.sync_team_role(), public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.my_role(), public.is_staff(), public.is_admin(), public.is_god(), public.team_can_manage(text),
  public.team_add(text,text,text), public.team_set_role(text,text), public.team_remove(text), public.team_transfer_god(text) to authenticated, service_role;
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- ── 5. Pictures ───────────────────────────────────────────────────────────
-- everyone can open a picture whose address they know; only staff can upload, replace, delete or list them

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760, array['image/jpeg','image/png','image/webp','image/gif','image/avif','application/pdf']);
create policy media_read   on storage.objects for select to authenticated using (bucket_id = 'media' and (select public.is_staff()));
create policy media_insert on storage.objects for insert to authenticated with check (bucket_id = 'media' and (select public.is_staff()));
create policy media_update on storage.objects for update to authenticated using (bucket_id = 'media' and (select public.is_staff())) with check (bucket_id = 'media' and (select public.is_staff()));
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and (select public.is_staff()));

-- ── 6. The owner — change this address ────────────────────────────────────
insert into public.admin_emails (email, role, note) values ('owner@example.com', 'god', 'site owner');

notify pgrst, 'reload schema';
