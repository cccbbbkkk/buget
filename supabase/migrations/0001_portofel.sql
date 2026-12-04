-- 0001_portofel.sql
-- Primul pas al bazei de date: portofel, membri, conturi, categorii, tranzactii, jurnal.
-- Se ruleaza o singura data in Supabase: SQL Editor -> lipeste tot fisierul -> Run.
-- Regula de acces, aceeasi peste tot: vezi si modifici doar randurile portofelelor in care esti membru.

-- ---------------------------------------------------------------- tabele

create table public.wallets (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) > 0),
  base_currency text not null default 'RON',
  created_by    uuid not null default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.wallet_members (
  wallet_id    uuid not null references public.wallets (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (length(trim(display_name)) > 0),
  role         text not null default 'member' check (role in ('admin', 'member')),
  created_at   timestamptz not null default now(),
  primary key (wallet_id, user_id)
);

create table public.accounts (
  id            uuid primary key default gen_random_uuid(),
  wallet_id     uuid not null references public.wallets (id) on delete cascade,
  owner_user_id uuid references auth.users (id),          -- gol = cont comun
  name          text not null check (length(trim(name)) > 0),
  type          text not null default 'current'
                check (type in ('current', 'savings', 'cash', 'credit_card', 'meal_vouchers', 'deposit', 'fx_cash', 'crypto', 'other')),
  currency      text not null default 'RON',
  active        boolean not null default true,
  sort_order    integer not null default 0,
  created_by    uuid default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (wallet_id, id)
);

create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  kind       text not null default 'expense' check (kind in ('expense', 'income')),
  sort_order integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wallet_id, id),
  unique (wallet_id, kind, name)
);

create table public.transactions (
  id          uuid primary key default gen_random_uuid(),   -- poate fi generat si pe telefon
  wallet_id   uuid not null references public.wallets (id) on delete cascade,
  kind        text not null default 'expense' check (kind in ('expense', 'income')),
  date        date not null default current_date,
  account_id  uuid not null,
  category_id uuid,
  amount      numeric(14, 2) not null check (amount <> 0),   -- negativ = retur
  tip         numeric(14, 2) not null default 0 check (tip >= 0),
  merchant    text,
  note        text,
  source      text not null default 'manual' check (source in ('manual', 'import', 'migration')),
  created_by  uuid default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,                                   -- stergere logica
  -- contul si categoria trebuie sa fie din acelasi portofel ca tranzactia
  foreign key (wallet_id, account_id)  references public.accounts (wallet_id, id),
  foreign key (wallet_id, category_id) references public.categories (wallet_id, id)
);

create index transactions_wallet_date_idx on public.transactions (wallet_id, date desc, created_at desc);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  wallet_id  uuid,
  table_name text not null,
  row_id     uuid,
  action     text not null,
  old_row    jsonb,
  new_row    jsonb,
  user_id    uuid,
  at         timestamptz not null default now()
);

create index audit_log_wallet_at_idx on public.audit_log (wallet_id, at desc);

-- ---------------------------------------------------------------- functii

-- Esti membru al portofelului? Folosita de toate politicile de acces.
create function public.is_wallet_member(p_wallet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wallet_members m
    where m.wallet_id = p_wallet and m.user_id = (select auth.uid())
  );
$$;

-- Creeaza un portofel pentru utilizatorul curent, cu el ca administrator, categoriile de pornire si un cont de numerar.
create function public.create_wallet(p_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_wallet uuid;
begin
  if v_user is null then
    raise exception 'Trebuie sa fii autentificat.';
  end if;

  insert into public.wallets (name, created_by) values (trim(p_name), v_user) returning id into v_wallet;
  insert into public.wallet_members (wallet_id, user_id, display_name, role)
    values (v_wallet, v_user, trim(p_display_name), 'admin');

  insert into public.categories (wallet_id, name, kind, sort_order)
  select v_wallet, c.name, 'expense', c.ord
  from (values ('Hrana', 1), ('Imbracaminte', 2), ('Utilitati', 3), ('Sanatate', 4), ('Vicii', 5),
               ('Recreere', 6), ('Cadouri', 7), ('Studii/cultura', 8), ('Bacsis', 9)) as c (name, ord);

  insert into public.accounts (wallet_id, owner_user_id, name, type, created_by)
    values (v_wallet, v_user, 'Numerar', 'cash', v_user);

  return v_wallet;
end;
$$;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Jurnal: cine, cand, ce, cu valorile vechi si noi. Nu blocheaza niciodata operatia (cerinta A4).
create function public.write_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
begin
  begin
    if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
    if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
    v_row := coalesce(v_new, v_old);
    insert into public.audit_log (wallet_id, table_name, row_id, action, old_row, new_row, user_id)
    values (
      case when tg_table_name = 'wallets' then (v_row ->> 'id')::uuid else (v_row ->> 'wallet_id')::uuid end,
      tg_table_name,
      case when v_row ? 'id' then (v_row ->> 'id')::uuid end,
      lower(tg_op), v_old, v_new, auth.uid()
    );
  exception when others then
    null;
  end;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- triggere

create trigger wallets_updated      before update on public.wallets      for each row execute function public.set_updated_at();
create trigger accounts_updated     before update on public.accounts     for each row execute function public.set_updated_at();
create trigger categories_updated   before update on public.categories   for each row execute function public.set_updated_at();
create trigger transactions_updated before update on public.transactions for each row execute function public.set_updated_at();

create trigger wallets_audit        after insert or update or delete on public.wallets        for each row execute function public.write_audit();
create trigger wallet_members_audit after insert or update or delete on public.wallet_members for each row execute function public.write_audit();
create trigger accounts_audit       after insert or update or delete on public.accounts       for each row execute function public.write_audit();
create trigger categories_audit     after insert or update or delete on public.categories     for each row execute function public.write_audit();
create trigger transactions_audit   after insert or update or delete on public.transactions   for each row execute function public.write_audit();

-- ---------------------------------------------------------------- acces

alter table public.wallets        enable row level security;
alter table public.wallet_members enable row level security;
alter table public.accounts       enable row level security;
alter table public.categories     enable row level security;
alter table public.transactions   enable row level security;
alter table public.audit_log      enable row level security;

-- Vizitatorii neautentificati nu au niciun drept.
revoke all on public.wallets, public.wallet_members, public.accounts, public.categories, public.transactions, public.audit_log from anon;
revoke all on function public.is_wallet_member(uuid), public.create_wallet(text, text), public.write_audit(), public.set_updated_at() from public, anon;

grant select, update on public.wallets to authenticated;            -- crearea se face doar prin create_wallet()
grant select on public.wallet_members to authenticated;
grant select, insert, update, delete on public.accounts, public.categories, public.transactions to authenticated;
grant select on public.audit_log to authenticated;
grant execute on function public.is_wallet_member(uuid), public.create_wallet(text, text) to authenticated;

create policy wallets_select on public.wallets for select to authenticated using (public.is_wallet_member(id));
create policy wallets_update on public.wallets for update to authenticated
  using (public.is_wallet_member(id)) with check (public.is_wallet_member(id));

create policy wallet_members_select on public.wallet_members for select to authenticated
  using (public.is_wallet_member(wallet_id));

create policy accounts_all on public.accounts for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));

create policy categories_all on public.categories for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));

create policy transactions_all on public.transactions for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));

create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_wallet_member(wallet_id));
