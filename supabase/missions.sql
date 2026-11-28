-- Ledger: missions table. Run this once in Supabase, SQL Editor, New query.
create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  notes text,
  area text not null default 'personal',
  priority smallint not null default 2,
  status text not null default 'todo',
  due_date date,
  due_time time,
  repeat text,
  steps jsonb not null default '[]'::jsonb,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists missions_user_due on public.missions (user_id, due_date);
alter table public.missions enable row level security;
drop policy if exists "missions are yours" on public.missions;
create policy "missions are yours" on public.missions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
