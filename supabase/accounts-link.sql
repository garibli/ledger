-- Ledger: link expenses and income to your accounts. Run this once in Supabase, SQL Editor, New query.
alter table public.entries add column if not exists account_id text;
alter table public.entries add column if not exists account_amount numeric;
