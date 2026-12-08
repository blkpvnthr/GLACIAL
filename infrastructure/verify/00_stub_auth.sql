-- Local-only stub of Supabase's auth schema so the RLS policy logic can be verified
-- without the full Supabase stack. In production these are provided by Supabase.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
