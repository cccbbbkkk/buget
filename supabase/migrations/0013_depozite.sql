-- 0013_depozite.sql
-- Extrase bancare: la legarea unei linii de depozit de un transfer existent (ex. depunerea importata din foaie, catre
-- „Imprumuturi si depozite (import)”), se poate muta si celalalt capat al transferului, in contul „Depozite” al portofelului:
-- `other_account_id` la actiunea 'link' din bank_lines_apply. Capatul de dinainte se tine minte in `link_prev`, deci „Anuleaza”
-- si stergerea extrasului il pun la loc (bank_line_reset din 0012 stie deja sa refaca ambele capete).
-- Inlocuieste doar functia bank_lines_apply; tabelele si datele raman neatinse, drepturile functiei se pastreaza.
-- Se ruleaza dupa 0012, inainte de publicarea aplicatiei: SQL Editor -> lipeste tot fisierul -> Run.

-- Rezolva mai multe linii odata, totul sau nimic. p_items: [{line_id, action, ...}], action:
--   'create': {tx: {kind, account_id, to_account_id, amount, to_amount, category_id, merchant, note, date, id, tags}} face o miscare noua.
--             Contul extrasului este contul miscarii (la transfer: sursa la plata, destinatia la incasare); suma vine din linie,
--             cu semnul potrivit (o incasare facuta cheltuiala = retur). La transfer intre monede diferite trebuie si suma din cealalta moneda.
--   'link':   {transaction_id, set_account, set_date, other_account_id} leaga linia de o miscare existenta, mutand-o optional pe contul extrasului
--             si pe data din extras (ce era inainte se tine minte, pentru anulare).
--             La un transfer, other_account_id muta si celalalt capat (tot in aceeasi moneda).
--   'ignore': linia nu devine miscare (ex. dobanda de cativa bani, sau ceva tinut altfel).
--   'reset':  anuleaza rezolvarea.
-- Intoarce cate s-au facut din fiecare. Scrie o singura linie de jurnal pentru tot apelul.
create or replace function public.bank_lines_apply(p_wallet uuid, p_items jsonb)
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
  v_other     uuid;
  v_other_old uuid;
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
      -- celalalt capat al transferului (ex. din „Imprumuturi si depozite (import)” in „Depozite”)
      v_other := (it ->> 'other_account_id')::uuid;
      if v_other is not null then
        if t.kind <> 'transfer' then
          raise exception 'Miscarea din % nu este un transfer, deci nu are alt cont la celalalt capat.', to_char(t.date, 'DD.MM.YYYY');
        end if;
        v_other_old := case when v.amount > 0 then t.account_id else t.to_account_id end;
        if v_other <> v_other_old then
          select currency into v_cur_to from public.accounts where id = v_other and wallet_id = p_wallet and deleted_at is null;
          if v_cur_to is null or v_other = v.account_id then
            raise exception 'Transferul din % (%) nu are contul de la celalalt capat.', to_char(v.date, 'DD.MM.YYYY'), v.amount;
          end if;
          if v_cur_to is distinct from (select currency from public.accounts where id = v_other_old) then
            raise exception 'Transferul din % nu se poate muta intr-un cont in alta moneda.', to_char(t.date, 'DD.MM.YYYY');
          end if;
          if exists (select 1 from public.bank_lines where transaction_id = t.id) then
            raise exception 'Transferul din % este deja legat de extrasul altui cont.', to_char(t.date, 'DD.MM.YYYY');
          end if;
          v_prev := v_prev || jsonb_build_object(case when v.amount > 0 then 'account_id' else 'to_account_id' end, v_other_old);
        end if;
      end if;
      if coalesce((it ->> 'set_date')::boolean, false) and t.date <> v.date then
        v_prev := v_prev || jsonb_build_object('date', t.date);
      end if;
      if v_prev <> '{}'::jsonb then
        update public.transactions set
          account_id    = case when not v_prev ? 'account_id' then account_id
                               when t.kind = 'transfer' and v.amount > 0 then v_other else v.account_id end,
          to_account_id = case when not v_prev ? 'to_account_id' then to_account_id
                               when v.amount > 0 then v.account_id else v_other end,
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
