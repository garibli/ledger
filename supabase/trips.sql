-- Ledger: trips. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  emoji text,
  start_date date not null,
  end_date date not null,
  budget numeric,
  currency text not null default 'GBP',
  notes text,
  created_at timestamptz not null default now()
);
alter table public.trips enable row level security;
drop policy if exists "trips are yours" on public.trips;
create policy "trips are yours" on public.trips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- lets each expense say which trip it belongs to
alter table public.entries add column if not exists trip_id uuid references public.trips (id) on delete set null;
