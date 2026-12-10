-- 0006_invitatii.sql
-- Invitarea altor persoane in portofel (de exemplu partenerul de viata), fara e-mail trimis de aplicatie:
-- administratorul scrie adresa persoanei; cand persoana intra in aplicatie cu acea adresa (cont creat cu link sau de
-- administrator in Supabase -> Authentication -> Users), devine automat membru al portofelului.
-- Toate schimbarile trec prin functiile de mai jos; tabelul de invitatii nu se scrie direct.
-- Se ruleaza o singura data, dupa 0005: SQL Editor -> lipeste tot fisierul -> Run.

create table public.wallet_invites (
  id           uuid primary key default gen_random_uuid(),
  wallet_id    uuid not null references public.wallets (id) on delete cascade,
  email        text not null check (email = lower(trim(email)) and email like '%_@_%'),
  display_name text not null check (length(trim(display_name)) > 0),
  role         text not null default 'member' check (role in ('admin', 'member')),
  created_by   uuid default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users (id)
);

-- O singura invitatie in asteptare pe adresa, in fiecare portofel.
create unique index wallet_invites_pending_idx on public.wallet_invites (wallet_id, email) where accepted_at is null;

create trigger wallet_invites_audit after insert or update or delete on public.wallet_invites
  for each row execute function public.write_audit();

create function public.is_wallet_admin(p_wallet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wallet_members m
    where m.wallet_id = p_wallet and m.user_id = (select auth.uid()) and m.role = 'admin'
  );
$$;

alter table public.wallet_invites enable row level security;
revoke all on public.wallet_invites from anon;
grant select on public.wallet_invites to authenticated;

-- Invitatiile unui portofel le vad doar administratorii lui.
create policy wallet_invites_select on public.wallet_invites for select to authenticated
  using (public.is_wallet_admin(wallet_id));

-- Invita o adresa in portofel. O invitatie in asteptare pentru aceeasi adresa este actualizata, nu dublata.
create function public.invite_member(p_wallet uuid, p_email text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_id    uuid;
begin
  if not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul portofelului poate invita.';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Adresa de e-mail nu pare corecta.';
  end if;
  if length(trim(coalesce(p_display_name, ''))) = 0 then
    raise exception 'Scrie numele cu care apare persoana in portofel.';
  end if;
  if exists (select 1 from public.wallet_members m join auth.users u on u.id = m.user_id
             where m.wallet_id = p_wallet and lower(u.email) = v_email) then
    raise exception 'Aceasta persoana este deja membru al portofelului.';
  end if;
  update public.wallet_invites set display_name = trim(p_display_name)
    where wallet_id = p_wallet and email = v_email and accepted_at is null
    returning id into v_id;
  if v_id is null then
    insert into public.wallet_invites (wallet_id, email, display_name) values (p_wallet, v_email, trim(p_display_name))
      returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Anuleaza o invitatie care nu a fost inca folosita.
create function public.cancel_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet uuid;
begin
  select wallet_id into v_wallet from public.wallet_invites where id = p_invite and accepted_at is null;
  if v_wallet is null or not public.is_wallet_admin(v_wallet) then
    raise exception 'Invitatia nu exista sau nu o poti anula.';
  end if;
  delete from public.wallet_invites where id = p_invite;
end;
$$;

-- Apelata de aplicatie la fiecare intrare: utilizatorul curent devine membru in portofelele in care a fost invitat
-- pe adresa lui. Doar pentru adrese confirmate (cont creat cu link pe e-mail sau confirmat de administrator).
-- Intoarce cate portofele noi au fost adaugate.
create function public.accept_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_email text;
  v_count integer := 0;
  r       record;
begin
  select lower(u.email) into v_email from auth.users u where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is null then
    return 0;
  end if;
  for r in select * from public.wallet_invites where email = v_email and accepted_at is null loop
    insert into public.wallet_members (wallet_id, user_id, display_name, role)
      values (r.wallet_id, v_user, r.display_name, r.role)
      on conflict (wallet_id, user_id) do nothing;
    update public.wallet_invites set accepted_at = now(), accepted_by = v_user where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Scoate un membru din portofel. Administratorul nu se poate scoate pe sine (portofelul ar ramane fara administrator).
-- Conturile, miscarile si jurnalul raman; persoana nu le mai vede.
create function public.remove_member(p_wallet uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul portofelului poate scoate membri.';
  end if;
  if p_user = auth.uid() then
    raise exception 'Nu te poti scoate singur din portofel.';
  end if;
  delete from public.wallet_members where wallet_id = p_wallet and user_id = p_user;
end;
$$;

revoke all on function public.is_wallet_admin(uuid), public.invite_member(uuid, text, text), public.cancel_invite(uuid),
  public.accept_invites(), public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.is_wallet_admin(uuid), public.invite_member(uuid, text, text), public.cancel_invite(uuid),
  public.accept_invites(), public.remove_member(uuid, uuid) to authenticated;
