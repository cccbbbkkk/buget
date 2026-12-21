-- 0012_extrase.sql
-- Extrase bancare (deocamdata Raiffeisen, xlsx): extrasele incarcate raman in baza, linie cu linie, ca intrari de rezolvat.
--   - contul bancar isi tine IBAN-ul, pus la primul extras: un extras al altui cont nu se poate incarca pe el din greseala;
--   - cu cine se fac plati (contrapartidele: un IBAN, un comerciant la card, numerarul) se scrie o singura data pe portofel,
--     cu ce inseamna (transfer catre un cont al nostru, cheltuiala, venit, de ignorat; gol = de lamurit);
--   - fiecare linie de extras devine o miscare noua in portofel, se leaga de o miscare existenta (ex. una importata din foaie
--     pe „Neatribuit (import)”, mutata atunci pe contul extrasului) sau se ignora. Nimic nu se rezolva singur la incarcare;
--   - orice rezolvare se poate anula, iar stergerea unui extras anuleaza tot ce s-a facut din liniile lui.
-- Se ruleaza o singura data, dupa 0011: SQL Editor -> lipeste tot fisierul -> Run.
-- Are nevoie de Postgres 15 sau mai nou (`on delete set null (coloana)`), ca proiectele Supabase de acum.

-- ---------------------------------------------------------------- IBAN-ul contului

alter table public.accounts add column iban text check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$');

-- Un IBAN apartine unui singur cont (nesters) din portofel.
create unique index accounts_iban_key on public.accounts (wallet_id, iban) where iban is not null and deleted_at is null;

-- ---------------------------------------------------------------- miscarile facute din extras

-- Felul nou de origine: 'bank' = miscare facuta dintr-o linie de extras (linia o arata, prin bank_lines.transaction_id).
-- Constrangerea din 0001 nu are nume dat de noi; se cauta.
do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.transactions'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%source%' loop
    execute format('alter table public.transactions drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.transactions add constraint transactions_source_check check (source in ('manual', 'import', 'migration', 'bank'));

-- Ca la importul din foaie: miscarile facute din extras nu se scriu in jurnal una cate una la inserare si la stergere;
-- fiecare rezolvare scrie o linie de jurnal (bank_lines_apply), cu ce s-a facut. Corecturile ulterioare se jurnalizeaza ca la oricare miscare.
drop trigger transactions_audit_insert on public.transactions;
drop trigger transactions_audit_delete on public.transactions;
create trigger transactions_audit_insert after insert on public.transactions
  for each row when (new.source not in ('import', 'bank')) execute function public.write_audit();
create trigger transactions_audit_delete after delete on public.transactions
  for each row when (old.source not in ('import', 'bank')) execute function public.write_audit();

-- ---------------------------------------------------------------- tabele

-- Cu cine se fac plati, o singura data pe portofel. Cheia o da citirea extrasului:
-- 'iban:<IBAN>' (ordine de plata), 'card:<comerciant>' (plati cu cardul), 'cash' (ATM si depuneri: un singur „Numerar”), 'text:<descriere>'.
-- Ce inseamna o scrie omul: account_id = un cont din portofel (transfer intre conturile noastre), action = ce se face cu liniile ei.
create table public.bank_parties (
  id          uuid primary key default gen_random_uuid(),
  wallet_id   uuid not null references public.wallets (id) on delete cascade,
  key         text not null check (length(key) > 0),
  iban        text,
  card        boolean not null default false,
  name        text not null default '',
  bank        text,
  account_id  uuid,
  action      text check (action in ('expense', 'income', 'transfer', 'ignore')),   -- gol = de lamurit
  category_id uuid,
  merchant    text,                                                                  -- numele scris pe miscari, daca altul decat cel din extras
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (wallet_id, id),
  unique (wallet_id, key),
  foreign key (wallet_id, account_id)  references public.accounts (wallet_id, id) on delete set null (account_id),
  foreign key (wallet_id, category_id) references public.categories (wallet_id, id) on delete set null (category_id)
);

-- Un fisier de extras incarcat: antetul lui, ca sa se poata verifica soldurile si sa se poata sterge tot ce a adus.
create table public.bank_statements (
  id           uuid primary key default gen_random_uuid(),
  wallet_id    uuid not null references public.wallets (id) on delete cascade,
  account_id   uuid not null,
  bank         text not null,
  format       text not null,
  iban         text not null,
  currency     text not null,
  period_from  date,
  period_to    date,
  generated_on date,
  opening      numeric(14, 2),
  total_debit  numeric(14, 2),
  total_credit numeric(14, 2),
  closing      numeric(14, 2),
  file_name    text,
  line_count   integer not null default 0,   -- liniile din fisier
  inserted     integer not null default 0,   -- cele noi; restul erau deja in baza, dintr-un extras anterior
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  unique (wallet_id, id),
  foreign key (wallet_id, account_id) references public.accounts (wallet_id, id)
);

-- O linie de extras. Suma are semn: plata < 0, incasare > 0, in moneda contului.
-- Amprenta (fingerprint) recunoaste linia la reincarcarea aceluiasi extras sau a unuia care se suprapune: nu se dubleaza.
create table public.bank_lines (
  id             uuid primary key default gen_random_uuid(),
  wallet_id      uuid not null references public.wallets (id) on delete cascade,
  statement_id   uuid not null,
  account_id     uuid not null,
  fingerprint    text not null,
  row_no         integer,                    -- randul din fisier
  seq            integer not null default 1, -- a cata linie identica din fisier
  booking_date   date not null,              -- data inregistrarii la banca
  tx_date        date,
  card_date      date,                       -- data utilizarii cardului
  date           date not null,              -- data platii: a cardului, altfel a tranzactiei
  amount         numeric(14, 2) not null check (amount <> 0),
  kind           text not null default 'other',
  party_id       uuid,
  party_name     text,                       -- numele scris pe aceasta linie
  description    text not null default '',
  details        text,                       -- mesajul platii, referinte
  op_ref         text,
  deposit_ref    text,
  card_tail      text,
  fx_currency    text,
  fx_amount      numeric(14, 2),
  fx_rate        numeric(14, 6),
  status         text not null default 'new' check (status in ('new', 'created', 'linked', 'ignored')),
  transaction_id uuid references public.transactions (id) on delete set null,
  link_prev      jsonb,                      -- la legare: contul / data de dinainte ale miscarii, pentru anulare
  resolved_by    uuid references auth.users (id),
  resolved_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (wallet_id, fingerprint),
  foreign key (wallet_id, statement_id) references public.bank_statements (wallet_id, id) on delete cascade,
  foreign key (wallet_id, account_id)   references public.accounts (wallet_id, id),
  foreign key (wallet_id, party_id)     references public.bank_parties (wallet_id, id) on delete set null (party_id),
  check ((status in ('created', 'linked')) = (transaction_id is not null))
);

create index bank_lines_statement_idx   on public.bank_lines (statement_id);
create index bank_lines_account_idx     on public.bank_lines (wallet_id, account_id, date);
create index bank_lines_party_idx       on public.bank_lines (party_id) where party_id is not null;
create index bank_lines_transaction_idx on public.bank_lines (transaction_id) where transaction_id is not null;
create index bank_statements_account_idx on public.bank_statements (wallet_id, account_id, period_from);

-- ---------------------------------------------------------------- triggere

create trigger bank_parties_updated before update on public.bank_parties for each row execute function public.set_updated_at();

-- Contrapartidele apar la incarcare (scrise o data, in linia de jurnal a extrasului); se jurnalizeaza schimbarile facute de om.
create trigger bank_parties_audit after update or delete on public.bank_parties for each row execute function public.write_audit();

-- Daca miscarea unei linii dispare (stearsa in bloc, ca importul din foaie, sau anulata dintr-o alta linie),
-- linia redevine de rezolvat, in loc sa ramana „rezolvata” fara miscare.
create function public.bank_line_unlinked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.transaction_id is null and old.transaction_id is not null and new.status in ('created', 'linked') then
    new.status := 'new';
    new.link_prev := null;
    new.resolved_by := null;
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create trigger bank_lines_unlinked before update on public.bank_lines for each row execute function public.bank_line_unlinked();

-- ---------------------------------------------------------------- incarcarea unui extras

-- p_statement: antetul ({bank, format, iban, currency, period_from, period_to, generated_on, opening, total_debit, total_credit, closing, file_name});
-- p_parties: [{key, iban, card, name, bank}]; p_lines: [{fingerprint, row_no, seq, booking_date, tx_date, card_date, date, amount, kind,
-- party_key, party_name, description, details, op_ref, deposit_ref, card_tail, fx_currency, fx_amount, fx_rate}].
-- Intoarce {statement_id, inserted, skipped, parties, iban_set}. Daca toate liniile erau deja in baza, extrasul nu se pastreaza (statement_id gol).
create function public.import_statement(p_wallet uuid, p_account uuid, p_statement jsonb, p_parties jsonb, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc      public.accounts%rowtype;
  v_iban     text := upper(regexp_replace(coalesce(p_statement ->> 'iban', ''), '\s', '', 'g'));
  v_currency text := upper(coalesce(p_statement ->> 'currency', ''));
  v_other    text;
  v_iban_set boolean := false;
  v_id       uuid;
  v_total    integer;
  v_inserted integer;
  v_parties  integer;
  v_debit    numeric;
  v_credit   numeric;
begin
  if not public.is_wallet_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel.';
  end if;
  if (select kind from public.wallets where id = p_wallet) <> 'personal' then
    raise exception 'Extrasele se incarca doar in portofelul personal.';
  end if;
  select * into v_acc from public.accounts where id = p_account and wallet_id = p_wallet and deleted_at is null for update;
  if not found then
    raise exception 'Contul ales nu exista in acest portofel.';
  end if;
  if v_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$' then
    raise exception 'Extrasul nu are un IBAN valid.';
  end if;
  if v_currency <> v_acc.currency then
    raise exception 'Extrasul este in %, iar contul „%” este in %.', v_currency, v_acc.name, v_acc.currency;
  end if;
  if v_acc.iban is null then
    select name into v_other from public.accounts
    where wallet_id = p_wallet and iban = v_iban and deleted_at is null and id <> p_account;
    if found then
      raise exception 'Extrasul este al contului „%”, nu al contului „%”.', v_other, v_acc.name;
    end if;
    update public.accounts set iban = v_iban where id = p_account;
    v_iban_set := true;
  elsif v_acc.iban <> v_iban then
    raise exception 'Extrasul este al altui cont (alt IBAN), nu al contului „%”.', v_acc.name;
  end if;

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Extrasul nu are nicio linie.';
  end if;
  v_total := jsonb_array_length(p_lines);
  -- liniile trebuie sa dea rulajele din antet: un fisier citit pe jumatate nu intra in baza
  select coalesce(sum(-x.amount) filter (where x.amount < 0), 0), coalesce(sum(x.amount) filter (where x.amount > 0), 0)
    into v_debit, v_credit
  from jsonb_to_recordset(p_lines) as x(amount numeric);
  if (p_statement ->> 'total_debit')::numeric <> v_debit or (p_statement ->> 'total_credit')::numeric <> v_credit then
    raise exception 'Liniile nu dau rulajele din antetul extrasului; extrasul nu s-a incarcat.';
  end if;

  -- contrapartidele noi; cele deja cunoscute raman cum le-a lasat omul
  insert into public.bank_parties (wallet_id, key, iban, card, name, bank)
  select distinct on (x.key) p_wallet, x.key, nullif(x.iban, ''), coalesce(x.card, false), coalesce(x.name, ''), nullif(x.bank, '')
  from jsonb_to_recordset(coalesce(p_parties, '[]'::jsonb)) as x(key text, iban text, card boolean, name text, bank text)
  where coalesce(x.key, '') <> ''
  on conflict (wallet_id, key) do nothing;
  get diagnostics v_parties = row_count;

  insert into public.bank_statements (wallet_id, account_id, bank, format, iban, currency, period_from, period_to, generated_on,
                                      opening, total_debit, total_credit, closing, file_name, line_count)
  values (p_wallet, p_account, coalesce(p_statement ->> 'bank', ''), coalesce(p_statement ->> 'format', ''), v_iban, v_currency,
          (p_statement ->> 'period_from')::date, (p_statement ->> 'period_to')::date, (p_statement ->> 'generated_on')::date,
          (p_statement ->> 'opening')::numeric, (p_statement ->> 'total_debit')::numeric, (p_statement ->> 'total_credit')::numeric,
          (p_statement ->> 'closing')::numeric, p_statement ->> 'file_name', v_total)
  returning id into v_id;

  insert into public.bank_lines (wallet_id, statement_id, account_id, fingerprint, row_no, seq, booking_date, tx_date, card_date, date,
                                 amount, kind, party_id, party_name, description, details, op_ref, deposit_ref, card_tail,
                                 fx_currency, fx_amount, fx_rate)
  select p_wallet, v_id, p_account, x.fingerprint, x.row_no, coalesce(x.seq, 1), x.booking_date, x.tx_date, x.card_date,
         coalesce(x.date, x.booking_date), x.amount, coalesce(x.kind, 'other'), p.id, x.party_name, coalesce(x.description, ''),
         x.details, x.op_ref, x.deposit_ref, x.card_tail, x.fx_currency, x.fx_amount, x.fx_rate
  from jsonb_to_recordset(p_lines) as x(fingerprint text, row_no integer, seq integer, booking_date date, tx_date date, card_date date,
                                        date date, amount numeric, kind text, party_key text, party_name text, description text,
                                        details text, op_ref text, deposit_ref text, card_tail text, fx_currency text,
                                        fx_amount numeric, fx_rate numeric)
  left join public.bank_parties p on p.wallet_id = p_wallet and p.key = x.party_key
  on conflict (wallet_id, fingerprint) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    delete from public.bank_statements where id = v_id;
    return jsonb_build_object('statement_id', null, 'inserted', 0, 'skipped', v_total, 'parties', v_parties, 'iban_set', v_iban_set);
  end if;
  update public.bank_statements set inserted = v_inserted where id = v_id;

  insert into public.audit_log (wallet_id, table_name, row_id, action, new_row, user_id)
  values (p_wallet, 'bank_statements', v_id, 'import', jsonb_build_object(
    'account_id', p_account, 'bank', p_statement ->> 'bank', 'file_name', p_statement ->> 'file_name',
    'period_from', p_statement ->> 'period_from', 'period_to', p_statement ->> 'period_to',
    'lines', v_total, 'inserted', v_inserted, 'parties', v_parties), auth.uid());

  return jsonb_build_object('statement_id', v_id, 'inserted', v_inserted, 'skipped', v_total - v_inserted,
                            'parties', v_parties, 'iban_set', v_iban_set);
end;
$$;

-- ---------------------------------------------------------------- rezolvarea liniilor

-- Readuce o linie la „de rezolvat” si anuleaza ce s-a facut din ea: miscarea facuta din linie se sterge,
-- miscarea legata isi recapata contul si data de dinainte. Intoarce ce stare avea linia. Folosita doar de functiile de mai jos.
create function public.bank_line_reset(p_line uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.bank_lines%rowtype;
begin
  select * into v from public.bank_lines where id = p_line for update;
  if not found or v.status = 'new' then
    return 'new';
  end if;
  update public.bank_lines set status = 'new', transaction_id = null, link_prev = null, resolved_by = null, resolved_at = null
  where id = p_line;
  if v.status = 'created' then
    delete from public.transactions where id = v.transaction_id and source = 'bank';
  elsif v.status = 'linked' and v.link_prev is not null then
    update public.transactions set
      account_id    = case when v.link_prev ? 'account_id'    then (v.link_prev ->> 'account_id')::uuid    else account_id end,
      to_account_id = case when v.link_prev ? 'to_account_id' then (v.link_prev ->> 'to_account_id')::uuid else to_account_id end,
      date          = case when v.link_prev ? 'date'          then (v.link_prev ->> 'date')::date          else date end
    where id = v.transaction_id;
  end if;
  return v.status;
end;
$$;

-- Rezolva mai multe linii odata, totul sau nimic. p_items: [{line_id, action, ...}], action:
--   'create': {tx: {kind, account_id, to_account_id, amount, to_amount, category_id, merchant, note, date, id, tags}} face o miscare noua.
--             Contul extrasului este contul miscarii (la transfer: sursa la plata, destinatia la incasare); suma vine din linie,
--             cu semnul potrivit (o incasare facuta cheltuiala = retur). La transfer intre monede diferite trebuie si suma din cealalta moneda.
--   'link':   {transaction_id, set_account, set_date} leaga linia de o miscare existenta, mutand-o optional pe contul extrasului
--             si pe data din extras (ce era inainte se tine minte, pentru anulare).
--   'ignore': linia nu devine miscare (ex. dobanda de cativa bani, sau ceva tinut altfel).
--   'reset':  anuleaza rezolvarea.
-- Intoarce cate s-au facut din fiecare. Scrie o singura linie de jurnal pentru tot apelul.
create function public.bank_lines_apply(p_wallet uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  it          jsonb;
  tx          jsonb;
  v           public.bank_lines%rowtype;
  t           public.transactions%rowtype;
  v_action    text;
  v_kind      text;
  v_id        uuid;
  v_from      uuid;
  v_to        uuid;
  v_amount    numeric;
  v_to_amount numeric;
  v_cur_from  text;
  v_cur_to    text;
  v_prev      jsonb;
  v_was       text;
  v_counts    jsonb := '{"create": 0, "link": 0, "ignore": 0, "reset": 0}'::jsonb;
  v_items     jsonb := '[]'::jsonb;
  v_n         integer := 0;
begin
  if not public.is_wallet_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Lista de linii lipseste.';
  end if;

  for it in select value from jsonb_array_elements(p_items) loop
    v_action := it ->> 'action';
    if v_action is null or v_action not in ('create', 'link', 'ignore', 'reset') then
      raise exception 'Actiune necunoscuta pentru o linie de extras: %.', coalesce(v_action, '(lipsa)');
    end if;
    select * into v from public.bank_lines where id = (it ->> 'line_id')::uuid and wallet_id = p_wallet for update;
    if not found then
      raise exception 'Linia de extras nu exista in acest portofel.';
    end if;
    if v_action <> 'reset' and v.status <> 'new' then
      raise exception 'Linia din % (%) este deja rezolvata.', to_char(v.date, 'DD.MM.YYYY'), v.amount;
    end if;
    v_kind := null;
    v_was := null;

    if v_action = 'create' then
      tx := coalesce(it -> 'tx', '{}'::jsonb);
      v_kind := coalesce(tx ->> 'kind', case when v.amount < 0 then 'expense' else 'income' end);
      v_id := coalesce((tx ->> 'id')::uuid, gen_random_uuid());
      if v_kind = 'transfer' then
        if v.amount < 0 then
          v_from := v.account_id;
          v_to := (tx ->> 'to_account_id')::uuid;
        else
          v_from := (tx ->> 'account_id')::uuid;
          v_to := v.account_id;
        end if;
        select currency into v_cur_from from public.accounts where id = v_from and wallet_id = p_wallet and deleted_at is null;
        select currency into v_cur_to   from public.accounts where id = v_to   and wallet_id = p_wallet and deleted_at is null;
        if v_cur_from is null or v_cur_to is null or v_from = v_to then
          raise exception 'Transferul din % (%) nu are contul de la celalalt capat.', to_char(v.date, 'DD.MM.YYYY'), v.amount;
        end if;
        if v_cur_from = v_cur_to then
          v_amount := abs(v.amount);
          v_to_amount := null;
        elsif v.amount < 0 then
          v_amount := abs(v.amount);
          v_to_amount := (tx ->> 'to_amount')::numeric;
        else
          v_amount := (tx ->> 'amount')::numeric;
          v_to_amount := v.amount;
        end if;
        if v_amount is null or v_amount <= 0 or (v_cur_from <> v_cur_to and (v_to_amount is null or v_to_amount <= 0)) then
          raise exception 'Transferul intre % si % are nevoie de suma din ambele monede.', v_cur_from, v_cur_to;
        end if;
        insert into public.transactions (id, wallet_id, kind, date, account_id, to_account_id, to_amount, amount, merchant, note, source)
        values (v_id, p_wallet, 'transfer', coalesce((tx ->> 'date')::date, v.date), v_from, v_to, v_to_amount, v_amount,
                nullif(tx ->> 'merchant', ''), nullif(tx ->> 'note', ''), 'bank');
      elsif v_kind in ('expense', 'income') then
        insert into public.transactions (id, wallet_id, kind, date, account_id, category_id, amount, merchant, note, source)
        values (v_id, p_wallet, v_kind, coalesce((tx ->> 'date')::date, v.date), v.account_id, (tx ->> 'category_id')::uuid,
                case when v_kind = 'expense' then -v.amount else v.amount end,
                nullif(tx ->> 'merchant', ''), nullif(tx ->> 'note', ''), 'bank');
      else
        raise exception 'Fel de miscare necunoscut: %.', v_kind;
      end if;
      insert into public.transaction_tags (wallet_id, transaction_id, tag_id)
      select p_wallet, v_id, x::uuid from jsonb_array_elements_text(coalesce(tx -> 'tags', '[]'::jsonb)) as x;
      update public.bank_lines set status = 'created', transaction_id = v_id, resolved_by = auth.uid(), resolved_at = now()
      where id = v.id;

    elsif v_action = 'link' then
      select * into t from public.transactions
      where id = (it ->> 'transaction_id')::uuid and wallet_id = p_wallet and deleted_at is null for update;
      if not found then
        raise exception 'Miscarea de legat nu exista in acest portofel.';
      end if;
      if exists (select 1 from public.bank_lines where transaction_id = t.id and account_id = v.account_id) then
        raise exception 'Miscarea din % este deja legata de alta linie a acestui cont.', to_char(t.date, 'DD.MM.YYYY');
      end if;
      v_kind := t.kind;
      v_prev := '{}'::jsonb;
      if coalesce((it ->> 'set_account')::boolean, false) then
        if t.kind = 'transfer' and v.amount > 0 then
          if t.to_account_id <> v.account_id then v_prev := jsonb_build_object('to_account_id', t.to_account_id); end if;
        elsif t.account_id <> v.account_id then
          v_prev := jsonb_build_object('account_id', t.account_id);
        end if;
        if v_prev <> '{}'::jsonb and (select currency from public.accounts where id = coalesce((v_prev ->> 'account_id')::uuid, (v_prev ->> 'to_account_id')::uuid))
                                     <> (select currency from public.accounts where id = v.account_id) then
          raise exception 'Miscarea din % este in alta moneda decat contul extrasului.', to_char(t.date, 'DD.MM.YYYY');
        end if;
      end if;
      if coalesce((it ->> 'set_date')::boolean, false) and t.date <> v.date then
        v_prev := v_prev || jsonb_build_object('date', t.date);
      end if;
      if v_prev <> '{}'::jsonb then
        update public.transactions set
          account_id    = case when v_prev ? 'account_id'    then v.account_id else account_id end,
          to_account_id = case when v_prev ? 'to_account_id' then v.account_id else to_account_id end,
          date          = case when v_prev ? 'date'          then v.date       else date end
        where id = t.id;
      end if;
      update public.bank_lines set status = 'linked', transaction_id = t.id, link_prev = nullif(v_prev, '{}'::jsonb),
                                   resolved_by = auth.uid(), resolved_at = now()
      where id = v.id;

    elsif v_action = 'ignore' then
      update public.bank_lines set status = 'ignored', resolved_by = auth.uid(), resolved_at = now() where id = v.id;

    else
      v_was := public.bank_line_reset(v.id);
    end if;

    v_counts := jsonb_set(v_counts, array[v_action], to_jsonb((v_counts ->> v_action)::integer + 1));
    v_n := v_n + 1;
    if v_n <= 20 then
      v_items := v_items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'action', v_action, 'date', v.date, 'amount', v.amount, 'party', v.party_name, 'kind', v_kind, 'was', v_was)));
    end if;
  end loop;

  if v_n > 0 then
    insert into public.audit_log (wallet_id, table_name, action, new_row, user_id)
    values (p_wallet, 'bank_lines', 'apply', v_counts || jsonb_build_object('count', v_n, 'items', v_items), auth.uid());
  end if;
  return v_counts;
end;
$$;

-- Sterge un extras: intai anuleaza tot ce s-a facut din liniile lui (ca 'reset'), apoi sterge extrasul cu liniile lui.
-- Contrapartidele raman (pot fi folosite si de alte extrase). Intoarce {lines, created, linked, ignored}.
create function public.delete_statement(p_statement uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s       public.bank_statements%rowtype;
  l       record;
  v_was   text;
  v_lines integer;
  v_res   jsonb := '{"created": 0, "linked": 0, "ignored": 0}'::jsonb;
begin
  select * into s from public.bank_statements where id = p_statement;
  if not found or not public.is_wallet_member(s.wallet_id) then
    raise exception 'Extrasul nu exista.';
  end if;
  for l in select id from public.bank_lines where statement_id = s.id and status <> 'new' loop
    v_was := public.bank_line_reset(l.id);
    if v_was <> 'new' then
      v_res := jsonb_set(v_res, array[v_was], to_jsonb((v_res ->> v_was)::integer + 1));
    end if;
  end loop;
  select count(*) into v_lines from public.bank_lines where statement_id = s.id;
  delete from public.bank_statements where id = s.id;
  v_res := v_res || jsonb_build_object('lines', v_lines);

  insert into public.audit_log (wallet_id, table_name, row_id, action, old_row, user_id)
  values (s.wallet_id, 'bank_statements', s.id, 'delete', v_res || jsonb_build_object(
    'account_id', s.account_id, 'bank', s.bank, 'file_name', s.file_name,
    'period_from', s.period_from, 'period_to', s.period_to), auth.uid());
  return v_res;
end;
$$;

-- ---------------------------------------------------------------- acces

alter table public.bank_parties    enable row level security;
alter table public.bank_statements enable row level security;
alter table public.bank_lines      enable row level security;

-- Extrasele si liniile se scriu doar prin functiile de mai sus; la contrapartide omul poate schimba doar ce inseamna.
revoke all on public.bank_parties, public.bank_statements, public.bank_lines from anon, authenticated;
grant select on public.bank_parties, public.bank_statements, public.bank_lines to authenticated;
grant update (name, account_id, action, category_id, merchant, note) on public.bank_parties to authenticated;

create policy bank_parties_select    on public.bank_parties    for select to authenticated using (public.is_wallet_member(wallet_id));
create policy bank_parties_update    on public.bank_parties    for update to authenticated
  using (public.is_wallet_member(wallet_id)) with check (public.is_wallet_member(wallet_id));
create policy bank_statements_select on public.bank_statements for select to authenticated using (public.is_wallet_member(wallet_id));
create policy bank_lines_select      on public.bank_lines      for select to authenticated using (public.is_wallet_member(wallet_id));

revoke all on function public.bank_line_unlinked(), public.bank_line_reset(uuid),
  public.import_statement(uuid, uuid, jsonb, jsonb, jsonb), public.bank_lines_apply(uuid, jsonb), public.delete_statement(uuid)
  from public, anon, authenticated;
grant execute on function public.import_statement(uuid, uuid, jsonb, jsonb, jsonb), public.bank_lines_apply(uuid, jsonb),
  public.delete_statement(uuid) to authenticated;
