-- 0008_grup_stergere.sql
-- Corectura la 0007: stergerea unui grup oprea cu „violates foreign key constraint group_shares_wallet_id_person_id_fkey”,
-- pentru ca stergerea in cascada a portofelului ajungea la participanti inainte de partile care ii folosesc.
-- Acum grupul se goleste explicit, in ordine (parti, cheltuieli, invitatii, participanti), apoi se sterge portofelul.
-- Se ruleaza o singura data, dupa 0007: SQL Editor -> lipeste tot fisierul -> Run.

create or replace function public.delete_group(p_wallet uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(p_wallet) or not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul grupului il poate sterge.';
  end if;
  delete from public.group_shares   where wallet_id = p_wallet;
  delete from public.group_entries  where wallet_id = p_wallet;
  delete from public.wallet_invites where wallet_id = p_wallet;
  delete from public.group_people   where wallet_id = p_wallet;
  delete from public.wallets        where id = p_wallet and kind = 'group';
end;
$$;
