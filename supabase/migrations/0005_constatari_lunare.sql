-- 0005_constatari_lunare.sql
-- Constatari lunare: ce bani erau, pe fiecare rand de cont, la o anumita luna, plus cursul si totalurile in EUR.
-- Nu sunt miscari si nu schimba soldurile calculate; sunt cifrele scrise de utilizator in foaie (sau, mai tarziu,
-- notate de aplicatie la sfarsit de luna). Din ele se deseneaza averea in timp si zona de solduri din „Ca in Excel”.
-- Se ruleaza o singura data, dupa 0004: SQL Editor -> lipeste tot fisierul -> Run.

create table public.balance_snapshots (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  month      date not null check (extract(day from month) = 1),   -- prima zi a lunii
  -- account         = un rand de cont de sub TOTAL (`label` = numele randului)
  -- eur_rate        = cursul EUR al lunii
  -- cash_eur        = banii din conturi, in EUR
  -- saved_eur       = pus deoparte in luna aceea, in EUR
  -- net_worth_eur   = averea totala, in EUR
  -- expected_total / remaining_total / actual_total = „ar trebui sa fie”, „ar ramane”, „sunt” din randul de sume
  kind       text not null check (kind in ('account', 'eur_rate', 'cash_eur', 'saved_eur', 'net_worth_eur',
                                           'expected_total', 'remaining_total', 'actual_total')),
  label      text,
  account_id uuid references public.accounts (id) on delete set null,   -- gol la import; pentru constatarile viitoare
  amount     numeric(16, 4),   -- cat era de fapt
  expected   numeric(16, 4),   -- cat ar fi trebuit sa fie (doar la randurile de cont)
  sort_order integer not null default 0,
  source     text not null default 'manual' check (source in ('manual', 'import', 'auto')),
  import_ref text,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (amount is not null or expected is not null),
  check (kind <> 'account' or length(trim(coalesce(label, ''))) > 0)
);

create index balance_snapshots_month_idx on public.balance_snapshots (wallet_id, month);

create trigger balance_snapshots_updated before update on public.balance_snapshots
  for each row execute function public.set_updated_at();

-- Jurnal: ca la miscari, randurile venite din import nu se scriu unul cate unul.
create trigger balance_snapshots_audit_insert after insert on public.balance_snapshots
  for each row when (new.source <> 'import') execute function public.write_audit();
create trigger balance_snapshots_audit_update after update on public.balance_snapshots
  for each row execute function public.write_audit();
create trigger balance_snapshots_audit_delete after delete on public.balance_snapshots
  for each row when (old.source <> 'import') execute function public.write_audit();

alter table public.balance_snapshots enable row level security;
revoke all on public.balance_snapshots from anon;
grant select, insert, update, delete on public.balance_snapshots to authenticated;

create policy balance_snapshots_all on public.balance_snapshots for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));

-- Stergerea in bloc a importului scoate acum si constatarile venite din import.
-- Intoarce, ca pana acum, numarul de miscari sterse.
create or replace function public.delete_imported(p_wallet uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count     integer;
  v_snapshots integer;
begin
  if not public.is_wallet_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel.';
  end if;
  delete from public.transactions where wallet_id = p_wallet and source = 'import';
  get diagnostics v_count = row_count;
  delete from public.balance_snapshots where wallet_id = p_wallet and source = 'import';
  get diagnostics v_snapshots = row_count;
  insert into public.audit_log (wallet_id, table_name, action, old_row, user_id)
  values (p_wallet, 'transactions', 'import_delete', jsonb_build_object('count', v_count, 'snapshots', v_snapshots), auth.uid());
  return v_count;
end;
$$;
