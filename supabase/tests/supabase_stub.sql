-- Minimal stand-in for the parts of Supabase the migrations rely on.
-- NEVER run this against the real Supabase project.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create extension if not exists pgcrypto;
create schema auth;
create table auth.users (id uuid primary key, email text);
-- Supabase puts the signed-in user's JWT claims in request.jwt.claims (sub = user id, aal = MFA level)
create function auth.jwt() returns jsonb language sql stable
  as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner uuid);
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
-- New Supabase projects no longer grant table rights to anon/authenticated automatically:
-- every table and view must be granted explicitly (see migrations/0002_grants.sql).
-- So this stub grants nothing on public tables, and functions are not executable by PUBLIC.
alter default privileges in schema public revoke execute on functions from public;
