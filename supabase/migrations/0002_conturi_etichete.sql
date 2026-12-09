-- 0002_conturi_etichete.sql
-- Pasul 2: soldul conturilor („ce bani am si unde”) si etichete multiple pe tranzactii.
-- Se ruleaza o singura data, dupa 0001: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- solduri

-- Soldul de pornire al unui cont si ziua de la care e valabil. Tranzactiile cu data mai veche nu schimba soldul
-- (sunt deja cuprinse in el); cele din acea zi sau de dupa il schimba.
alter table public.accounts
  add column initial_balance      numeric(14, 2) not null default 0,
  add column initial_balance_date date not null default current_date;

-- Conturile existente: soldul 0 este valabil din ziua in care au fost create.
update public.accounts set initial_balance_date = created_at::date;

-- Sold curent pe cont = sold de pornire + venituri - cheltuieli (cu bacsis), calculat, nu stocat.
-- security_invoker: vederea respecta politicile de acces ale celui care o citeste.
create view public.account_balances
with (security_invoker = true) as
select
  a.id        as account_id,
  a.wallet_id as wallet_id,
  a.initial_balance
    + coalesce(sum(case when t.kind = 'income' then t.amount else -(t.amount + t.tip) end), 0) as balance
from public.accounts a
left join public.transactions t
  on  t.wallet_id = a.wallet_id
  and t.account_id = a.id
  and t.deleted_at is null
  and t.date >= a.initial_balance_date
where a.deleted_at is null
group by a.id, a.wallet_id, a.initial_balance;

-- ---------------------------------------------------------------- etichete

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wallet_id, id)
);

-- Acelasi nume o singura data in portofel, fara diferenta intre litere mari si mici.
create unique index tags_wallet_name_idx on public.tags (wallet_id, lower(name));

alter table public.transactions add constraint transactions_wallet_id_id_key unique (wallet_id, id);

-- O tranzactie poate avea oricate etichete; eticheta si tranzactia trebuie sa fie din acelasi portofel.
create table public.transaction_tags (
  wallet_id      uuid not null,
  transaction_id uuid not null,
  tag_id         uuid not null,
  created_at     timestamptz not null default now(),
  primary key (transaction_id, tag_id),
  foreign key (wallet_id, transaction_id) references public.transactions (wallet_id, id) on delete cascade,
  foreign key (wallet_id, tag_id)         references public.tags (wallet_id, id) on delete cascade
);

create index transaction_tags_tag_idx on public.transaction_tags (tag_id);

create trigger tags_updated before update on public.tags for each row execute function public.set_updated_at();

create trigger tags_audit             after insert or update or delete on public.tags             for each row execute function public.write_audit();
create trigger transaction_tags_audit after insert or update or delete on public.transaction_tags for each row execute function public.write_audit();

-- ---------------------------------------------------------------- acces

alter table public.tags             enable row level security;
alter table public.transaction_tags enable row level security;

revoke all on public.tags, public.transaction_tags, public.account_balances from anon;

grant select, insert, update, delete on public.tags, public.transaction_tags to authenticated;
grant select on public.account_balances to authenticated;

create policy tags_all on public.tags for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));

create policy transaction_tags_all on public.transaction_tags for all to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));
