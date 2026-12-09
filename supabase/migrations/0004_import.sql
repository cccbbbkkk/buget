-- 0004_import.sql
-- Pasul 5: importul istoricului din xlsx in portofel, cu posibilitatea de a-l sterge in bloc si de a-l relua.
-- Se ruleaza o singura data, dupa 0003: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- originea unei miscari importate

-- De unde vine miscarea: luna, celula din foaie si, cand un rand are mai multe plati, numarul platii
-- (ex. `2024-03 NJ45 #2`). Miscarile introduse de mana il au gol.
alter table public.transactions add column import_ref text;

create index transactions_import_idx on public.transactions (wallet_id) where source = 'import';

-- ---------------------------------------------------------------- jurnal

-- Un import inseamna mii de randuri. Ele nu se scriu in jurnal unul cate unul la inserare si la stergerea in bloc
-- (jurnalul s-ar umple cu copii ale fisierului); se scrie cate o singura linie pentru tot importul, mai jos.
-- Corecturile facute ulterior pe o miscare importata se jurnalizeaza ca la oricare alta.
drop trigger transactions_audit on public.transactions;

create trigger transactions_audit_insert after insert on public.transactions
  for each row when (new.source <> 'import') execute function public.write_audit();
create trigger transactions_audit_update after update on public.transactions
  for each row execute function public.write_audit();
create trigger transactions_audit_delete after delete on public.transactions
  for each row when (old.source <> 'import') execute function public.write_audit();

-- O linie de jurnal pentru un import terminat: cate miscari, din ce fisier, ce luni.
create function public.log_import(p_wallet uuid, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_wallet_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel.';
  end if;
  insert into public.audit_log (wallet_id, table_name, action, new_row, user_id)
  values (p_wallet, 'transactions', 'import', p_details, auth.uid());
end;
$$;

-- Sterge definitiv tot ce a venit din import in acest portofel si intoarce cate miscari au fost sterse.
-- Miscarile introduse de mana si conturile nu sunt atinse.
create function public.delete_imported(p_wallet uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_wallet_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel.';
  end if;
  delete from public.transactions where wallet_id = p_wallet and source = 'import';
  get diagnostics v_count = row_count;
  insert into public.audit_log (wallet_id, table_name, action, old_row, user_id)
  values (p_wallet, 'transactions', 'import_delete', jsonb_build_object('count', v_count), auth.uid());
  return v_count;
end;
$$;

revoke all on function public.log_import(uuid, jsonb), public.delete_imported(uuid) from public, anon;
grant execute on function public.log_import(uuid, jsonb), public.delete_imported(uuid) to authenticated;
