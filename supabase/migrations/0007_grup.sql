-- 0007_grup.sql
-- Portofelul de grup (cheltuieli comune cu prietenii, ca in Tricount): participanti, cheltuieli platite de unul si
-- impartite intre mai multi, rambursari intre participanti. Soldul fiecaruia = cat a platit - partea lui din tot.
-- Orice membru al grupului adauga, corecteaza si sterge (logic) orice cheltuiala; jurnalul tine toate operatiile.
-- Toate scrierile trec prin functiile de mai jos (cheltuiala si partile ei se salveaza impreuna); la sfarsitul fiecarei
-- operatii baza verifica faptul ca suma partilor este egala cu suma cheltuielii.
-- Se ruleaza o singura data, dupa 0006: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- felul portofelului

alter table public.wallets add column kind text not null default 'personal' check (kind in ('personal', 'group'));

-- Din aplicatie se poate schimba doar numele portofelului (felul si moneda raman cele de la creare).
revoke update on public.wallets from authenticated;
grant update (name) on public.wallets to authenticated;

-- ---------------------------------------------------------------- tabele

-- Participantii unui grup. Un participant poate avea cont in aplicatie (user_id) sau poate fi doar un nume;
-- legatura se face la primirea invitatiei (wallet_invites.person_id).
create table public.group_people (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  user_id    uuid references auth.users (id),
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wallet_id, id),
  unique (wallet_id, user_id)
);
create unique index group_people_name_idx on public.group_people (wallet_id, lower(name));

-- O cheltuiala (kind = expense) sau o rambursare intre doi participanti (kind = transfer: paid_by da banii,
-- singura parte este a celui care ii primeste).
create table public.group_entries (
  id         uuid primary key default gen_random_uuid(),   -- poate fi generat si pe telefon
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  kind       text not null default 'expense' check (kind in ('expense', 'transfer')),
  date       date not null default current_date,
  title      text not null check (length(trim(title)) > 0),
  amount     numeric(14, 2) not null check (amount > 0),
  paid_by    uuid not null,
  note       text,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                                    -- stergere logica
  unique (wallet_id, id),
  foreign key (wallet_id, paid_by) references public.group_people (wallet_id, id)
);
create index group_entries_wallet_date_idx on public.group_entries (wallet_id, date desc, created_at desc);

-- Partea fiecarui participant dintr-o cheltuiala. `fixed` = suma scrisa de mana (restul s-a impartit egal);
-- se pastreaza ca formularul sa arate la corectare ce a fost editat.
create table public.group_shares (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null,
  entry_id   uuid not null,
  person_id  uuid not null,
  amount     numeric(14, 2) not null check (amount > 0),
  fixed      boolean not null default false,
  unique (entry_id, person_id),
  foreign key (wallet_id, entry_id)  references public.group_entries (wallet_id, id) on delete cascade,
  foreign key (wallet_id, person_id) references public.group_people (wallet_id, id)
);
create index group_shares_person_idx on public.group_shares (person_id);

-- Invitatia intr-un grup este pentru un participant anume: la primire, participantul se leaga de contul persoanei.
alter table public.wallet_invites add column person_id uuid;
alter table public.wallet_invites add constraint wallet_invites_person_fkey
  foreign key (wallet_id, person_id) references public.group_people (wallet_id, id) on delete cascade;

-- ---------------------------------------------------------------- verificarea sumei

-- Ruleaza la sfarsitul tranzactiei (deferred), dupa ce cheltuiala si toate partile ei au fost scrise.
create function public.check_group_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid;
  v_amount numeric;
  v_kind   text;
  v_paid   uuid;
  v_sum    numeric;
  v_count  integer;
  v_self   integer;
begin
  -- fiecare ramura citeste doar coloanele tabelului ei (o expresie cu amandoua nu s-ar compila)
  if tg_table_name = 'group_entries' then
    v_id := coalesce(new.id, old.id);
  else
    v_id := coalesce(new.entry_id, old.entry_id);
  end if;
  select e.amount, e.kind, e.paid_by into v_amount, v_kind, v_paid from public.group_entries e where e.id = v_id;
  if not found then
    return null; -- cheltuiala a fost stearsa definitiv (de exemplu odata cu grupul)
  end if;
  select coalesce(sum(s.amount), 0), count(*), count(*) filter (where s.person_id = v_paid)
    into v_sum, v_count, v_self from public.group_shares s where s.entry_id = v_id;
  if v_count = 0 then
    raise exception 'Cheltuiala trebuie impartita intre cel putin un participant.';
  end if;
  if v_sum <> v_amount then
    raise exception 'Suma partilor (%) nu este egala cu suma cheltuielii (%).', v_sum, v_amount;
  end if;
  if v_kind = 'transfer' and (v_count <> 1 or v_self <> 0) then
    raise exception 'O rambursare merge de la un participant la altul.';
  end if;
  return null;
end;
$$;

create constraint trigger group_entries_check after insert or update on public.group_entries
  deferrable initially deferred for each row execute function public.check_group_entry();
create constraint trigger group_shares_check after insert or update or delete on public.group_shares
  deferrable initially deferred for each row execute function public.check_group_entry();

-- ---------------------------------------------------------------- jurnal si date de modificare

create trigger group_people_updated  before update on public.group_people  for each row execute function public.set_updated_at();
create trigger group_entries_updated before update on public.group_entries for each row execute function public.set_updated_at();

create trigger group_people_audit  after insert or update or delete on public.group_people  for each row execute function public.write_audit();
create trigger group_entries_audit after insert or update or delete on public.group_entries for each row execute function public.write_audit();
create trigger group_shares_audit  after insert or update or delete on public.group_shares  for each row execute function public.write_audit();

-- ---------------------------------------------------------------- functii

create function public.is_group_member(p_wallet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wallet_members m join public.wallets w on w.id = m.wallet_id
    where m.wallet_id = p_wallet and m.user_id = (select auth.uid()) and w.kind = 'group'
  );
$$;

-- Creeaza un grup; cel care il creeaza este administrator si primul participant.
create function public.create_group(p_name text, p_display_name text, p_currency text)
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
  if length(trim(coalesce(p_name, ''))) = 0 or length(trim(coalesce(p_display_name, ''))) = 0 then
    raise exception 'Scrie numele grupului si numele tau.';
  end if;
  if coalesce(p_currency, '') !~ '^[A-Z]{3}$' then
    raise exception 'Moneda trebuie sa fie un cod de trei litere (RON, EUR ...).';
  end if;
  insert into public.wallets (name, base_currency, kind, created_by) values (trim(p_name), p_currency, 'group', v_user)
    returning id into v_wallet;
  insert into public.wallet_members (wallet_id, user_id, display_name, role) values (v_wallet, v_user, trim(p_display_name), 'admin');
  insert into public.group_people (wallet_id, name, user_id) values (v_wallet, trim(p_display_name), v_user);
  return v_wallet;
end;
$$;

-- Adauga un participant (p_person gol) sau ii schimba numele. Cu o adresa de e-mail, participantul primeste si o
-- invitatie: devine membru (vede si scrie in grup) cand intra in aplicatie cu acea adresa. Doar administratorul.
create function public.save_group_person(p_wallet uuid, p_person uuid, p_name text, p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name   text := trim(coalesce(p_name, ''));
  v_email  text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_id     uuid := p_person;
  v_linked uuid;
  v_user   uuid;
begin
  if not public.is_group_member(p_wallet) or not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul grupului poate adauga sau redenumi participanti.';
  end if;
  if length(v_name) = 0 then
    raise exception 'Scrie numele participantului.';
  end if;
  if exists (select 1 from public.group_people p where p.wallet_id = p_wallet and lower(p.name) = lower(v_name)
             and p.id is distinct from v_id) then
    raise exception 'Exista deja un participant cu numele „%”.', v_name;
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Adresa de e-mail nu pare corecta.';
  end if;

  if v_id is null then
    insert into public.group_people (wallet_id, name) values (p_wallet, v_name) returning id into v_id;
  else
    select p.user_id into v_linked from public.group_people p where p.id = v_id and p.wallet_id = p_wallet;
    if not found then
      raise exception 'Participantul nu exista in acest grup.';
    end if;
    update public.group_people set name = v_name where id = v_id and name <> v_name;
    update public.wallet_members set display_name = v_name
      where wallet_id = p_wallet and user_id = v_linked and display_name <> v_name;
  end if;

  if v_email is not null then
    if v_linked is not null then
      raise exception 'Participantul are deja cont in grup.';
    end if;
    -- persoana este deja membru (de exemplu creatorul): se leaga direct
    select m.user_id into v_user from public.wallet_members m join auth.users u on u.id = m.user_id
      where m.wallet_id = p_wallet and lower(u.email) = v_email;
    if v_user is not null then
      if exists (select 1 from public.group_people p where p.wallet_id = p_wallet and p.user_id = v_user) then
        raise exception 'Adresa % este deja a altui participant.', v_email;
      end if;
      update public.group_people set user_id = v_user where id = v_id;
    else
      if exists (select 1 from public.wallet_invites i where i.wallet_id = p_wallet and i.email = v_email
                 and i.accepted_at is null and i.person_id is distinct from v_id) then
        raise exception 'Adresa % este deja invitata pentru alt participant.', v_email;
      end if;
      delete from public.wallet_invites where wallet_id = p_wallet and person_id = v_id and accepted_at is null and email <> v_email;
      insert into public.wallet_invites (wallet_id, email, display_name, person_id) values (p_wallet, v_email, v_name, v_id)
        on conflict (wallet_id, email) where accepted_at is null do update set display_name = excluded.display_name, person_id = excluded.person_id;
    end if;
  end if;
  return v_id;
end;
$$;

-- Sterge un participant care nu apare in nicio cheltuiala (nici stearsa) si nu are cont in grup.
create function public.remove_group_person(p_person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet uuid;
  v_user   uuid;
begin
  select p.wallet_id, p.user_id into v_wallet, v_user from public.group_people p where p.id = p_person;
  if v_wallet is null or not public.is_wallet_admin(v_wallet) then
    raise exception 'Participantul nu exista sau nu il poti sterge.';
  end if;
  if v_user is not null then
    raise exception 'Participantul are cont in grup; nu poate fi sters.';
  end if;
  if exists (select 1 from public.group_entries e where e.paid_by = p_person)
     or exists (select 1 from public.group_shares s where s.person_id = p_person) then
    raise exception 'Participantul apare in cheltuieli; nu poate fi sters.';
  end if;
  delete from public.group_people where id = p_person;
end;
$$;

-- Salveaza o cheltuiala sau o rambursare impreuna cu partile ei (p_shares: [{person_id, amount, fixed}]).
-- p_id nou = adaugare, p_id existent = corectura. Orice membru al grupului poate scrie orice cheltuiala.
create function public.save_group_entry(p_wallet uuid, p_id uuid, p_kind text, p_date date, p_title text, p_amount numeric,
                                        p_paid_by uuid, p_note text, p_shares jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_id    uuid := coalesce(p_id, gen_random_uuid());
  v_title text := trim(coalesce(p_title, ''));
  v_old   public.group_entries%rowtype;
  v_n     integer;
  v_parts integer := 0;   -- cate parti s-au schimbat
begin
  if not public.is_group_member(p_wallet) then
    raise exception 'Nu esti membru al acestui grup.';
  end if;
  if p_kind not in ('expense', 'transfer') then
    raise exception 'Fel de cheltuiala necunoscut: %.', p_kind;
  end if;
  if length(v_title) = 0 then
    raise exception 'Scrie ce s-a platit (de exemplu „Cina la munte”).';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Suma trebuie sa fie pozitiva, cu cel mult doua zecimale.';
  end if;
  if jsonb_typeof(p_shares) is distinct from 'array' then
    raise exception 'Lipsesc partile participantilor.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_shares) s
             where (s ->> 'amount')::numeric < 0 or (s ->> 'amount')::numeric <> round((s ->> 'amount')::numeric, 2)) then
    raise exception 'O parte nu este valida (negativa sau cu mai mult de doua zecimale).';
  end if;

  select * into v_old from public.group_entries where id = v_id;
  if found then
    if v_old.wallet_id <> p_wallet then
      raise exception 'Cheltuiala nu este in acest grup.';
    end if;
    if v_old.deleted_at is not null then
      raise exception 'Cheltuiala a fost stearsa intre timp.';
    end if;
    if v_old.kind <> p_kind then
      raise exception 'Felul cheltuielii nu se poate schimba.';
    end if;
  else
    insert into public.group_entries (id, wallet_id, kind, date, title, amount, paid_by, note)
      values (v_id, p_wallet, p_kind, coalesce(p_date, current_date), v_title, p_amount, p_paid_by, nullif(trim(p_note), ''));
  end if;

  -- Partile: se sterg cele care nu mai sunt, se scriu doar cele noi sau schimbate (ca jurnalul sa ramana usor de citit).
  delete from public.group_shares s
    where s.entry_id = v_id
      and s.person_id not in (select (x ->> 'person_id')::uuid from jsonb_array_elements(p_shares) x where (x ->> 'amount')::numeric > 0);
  get diagnostics v_n = row_count;
  v_parts := v_parts + v_n;
  insert into public.group_shares (wallet_id, entry_id, person_id, amount, fixed)
    select p_wallet, v_id, (x ->> 'person_id')::uuid, (x ->> 'amount')::numeric, coalesce((x ->> 'fixed')::boolean, false)
    from jsonb_array_elements(p_shares) x
    where (x ->> 'amount')::numeric > 0
  on conflict (entry_id, person_id) do update set amount = excluded.amount, fixed = excluded.fixed
    where public.group_shares.amount is distinct from excluded.amount or public.group_shares.fixed is distinct from excluded.fixed;
  get diagnostics v_n = row_count;
  v_parts := v_parts + v_n;

  -- Corectura: cheltuiala se rescrie o singura data, doar daca s-a schimbat ceva (in ea sau in parti),
  -- iar „modificat de” arata cine a facut-o.
  if v_old.id is not null then
    update public.group_entries
      set date = coalesce(p_date, date), title = v_title, amount = p_amount, paid_by = p_paid_by, note = nullif(trim(p_note), ''),
          updated_by = v_user
      where id = v_id
        and (v_parts > 0
             or (date, title, amount, paid_by, coalesce(note, ''))
                is distinct from (coalesce(p_date, date), v_title, p_amount, p_paid_by, coalesce(trim(p_note), '')));
  end if;
  return v_id;
end;
$$;

-- Stergere logica: cheltuiala nu mai intra in solduri, dar ramane in baza si in jurnal.
create function public.delete_group_entry(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet uuid;
begin
  select wallet_id into v_wallet from public.group_entries where id = p_id and deleted_at is null;
  if v_wallet is null or not public.is_group_member(v_wallet) then
    raise exception 'Cheltuiala nu exista sau nu o poti sterge.';
  end if;
  update public.group_entries set deleted_at = now(), updated_by = auth.uid() where id = p_id;
end;
$$;

-- Sterge definitiv un grup, cu tot ce contine (jurnalul ramane). Doar administratorul.
create function public.delete_group(p_wallet uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(p_wallet) or not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul grupului il poate sterge.';
  end if;
  delete from public.wallets where id = p_wallet and kind = 'group';
end;
$$;

-- La primirea unei invitatii intr-un grup, participantul se leaga de contul persoanei.
create or replace function public.accept_invites()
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
    if r.person_id is not null then
      update public.group_people set user_id = v_user
        where id = r.person_id and user_id is null
          and not exists (select 1 from public.group_people p where p.wallet_id = r.wallet_id and p.user_id = v_user);
    end if;
    update public.wallet_invites set accepted_at = now(), accepted_by = v_user where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Scoaterea unui membru dintr-un grup il dezleaga si de participant (cheltuielile lui raman, pe numele participantului),
-- ca participantul sa poata fi invitat din nou.
create or replace function public.remove_member(p_wallet uuid, p_user uuid)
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
  update public.group_people set user_id = null where wallet_id = p_wallet and user_id = p_user;
end;
$$;

-- ---------------------------------------------------------------- acces

alter table public.group_people  enable row level security;
alter table public.group_entries enable row level security;
alter table public.group_shares  enable row level security;

revoke all on public.group_people, public.group_entries, public.group_shares from anon;
grant select on public.group_people, public.group_entries, public.group_shares to authenticated; -- scrierea doar prin functii

create policy group_people_select  on public.group_people  for select to authenticated using (public.is_wallet_member(wallet_id));
create policy group_entries_select on public.group_entries for select to authenticated using (public.is_wallet_member(wallet_id));
create policy group_shares_select  on public.group_shares  for select to authenticated using (public.is_wallet_member(wallet_id));

revoke all on function public.check_group_entry(), public.is_group_member(uuid), public.create_group(text, text, text),
  public.save_group_person(uuid, uuid, text, text), public.remove_group_person(uuid),
  public.save_group_entry(uuid, uuid, text, date, text, numeric, uuid, text, jsonb), public.delete_group_entry(uuid),
  public.delete_group(uuid) from public, anon;
grant execute on function public.is_group_member(uuid), public.create_group(text, text, text),
  public.save_group_person(uuid, uuid, text, text), public.remove_group_person(uuid),
  public.save_group_entry(uuid, uuid, text, date, text, numeric, uuid, text, jsonb), public.delete_group_entry(uuid),
  public.delete_group(uuid) to authenticated;
