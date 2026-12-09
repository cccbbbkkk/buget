-- 0003_venituri_transferuri.sql
-- Pasul 3: venituri si transferuri intre conturi, ca soldurile sa urmeze toti banii, nu doar cheltuielile.
-- Se ruleaza o singura data, dupa 0002: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- transferuri

-- Un transfer scoate `amount` din contul sursa (account_id) si pune `to_amount` in contul destinatie
-- (to_account_id). `to_amount` se completeaza doar cand conturile au monede diferite (ex. cumparare de EUR);
-- altfel in destinatie intra aceeasi suma.
alter table public.transactions
  add column to_account_id uuid,
  add column to_amount     numeric(14, 2) check (to_amount > 0),
  add constraint transactions_to_account_fkey
    foreign key (wallet_id, to_account_id) references public.accounts (wallet_id, id);

alter table public.transactions drop constraint transactions_kind_check;
alter table public.transactions add constraint transactions_kind_check
  check (kind in ('expense', 'income', 'transfer'));

alter table public.transactions add constraint transactions_transfer_check check (
  (kind = 'transfer' and to_account_id is not null and to_account_id <> account_id and category_id is null and amount > 0)
  or
  (kind <> 'transfer' and to_account_id is null and to_amount is null)
);

-- Bacsisul exista doar la cheltuieli. (Numele `transactions_tip_check` e deja luat de regula `tip >= 0` din 0001.)
alter table public.transactions add constraint transactions_tip_kind_check check (kind = 'expense' or tip = 0);

create index transactions_to_account_idx on public.transactions (to_account_id) where to_account_id is not null;

-- ---------------------------------------------------------------- solduri

-- Sold curent = sold de pornire
--   + venituri - cheltuieli (cu bacsis) - transferuri plecate   (miscarile contului ca sursa)
--   + transferuri primite                                       (miscarile contului ca destinatie)
-- Pentru fiecare cont conteaza doar miscarile din ziua soldului sau de pornire ori de dupa.
create or replace view public.account_balances
with (security_invoker = true) as
select
  a.id        as account_id,
  a.wallet_id as wallet_id,
  a.initial_balance + coalesce((
    select sum(m.delta)
    from (
      select case t.kind
               when 'income'   then t.amount
               when 'transfer' then -t.amount
               else -(t.amount + t.tip)
             end as delta
      from public.transactions t
      where t.wallet_id = a.wallet_id and t.account_id = a.id
        and t.deleted_at is null and t.date >= a.initial_balance_date
      union all
      select coalesce(t.to_amount, t.amount) as delta
      from public.transactions t
      where t.wallet_id = a.wallet_id and t.to_account_id = a.id and t.kind = 'transfer'
        and t.deleted_at is null and t.date >= a.initial_balance_date
    ) m
  ), 0) as balance
from public.accounts a
where a.deleted_at is null;

-- ---------------------------------------------------------------- categorii de venit

-- Portofelele existente primesc categoriile de venit de pornire (se pot redenumi sau dezactiva ulterior).
insert into public.categories (wallet_id, name, kind, sort_order)
select w.id, c.name, 'income', c.ord
from public.wallets w
cross join (values ('Salariu', 1), ('Prima', 2), ('Chirie', 3), ('Dobanda', 4), ('Cashback / rewards', 5),
                   ('Rambursari primite', 6), ('Vanzari', 7), ('Investitii', 8), ('Alte venituri', 9)) as c (name, ord)
on conflict (wallet_id, kind, name) do nothing;

-- Portofelele noi le primesc de la creare.
create or replace function public.create_wallet(p_name text, p_display_name text)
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

  insert into public.categories (wallet_id, name, kind, sort_order)
  select v_wallet, c.name, 'income', c.ord
  from (values ('Salariu', 1), ('Prima', 2), ('Chirie', 3), ('Dobanda', 4), ('Cashback / rewards', 5),
               ('Rambursari primite', 6), ('Vanzari', 7), ('Investitii', 8), ('Alte venituri', 9)) as c (name, ord);

  insert into public.accounts (wallet_id, owner_user_id, name, type, created_by)
    values (v_wallet, v_user, 'Numerar', 'cash', v_user);

  return v_wallet;
end;
$$;
