-- 0010_pontaj.sql
-- Portofelul de timp (pontaj): timpul lucrat de o persoana la un loc de munca. Cel mult un pontaj pe zi si portofel;
-- orice membru al portofelului ponteaza, corecteaza si sterge (logic), iar jurnalul tine cine a facut-o.
-- Norma pe zi, tariful pe ora, sporul pentru suplimentare si intervalul precompletat stau intr-un tabel de configurari
-- cu istoric („valabil de la data”); ziua pontata tine doar timpul, intervalul si nota. Suplimentarul, soldul si venitul
-- se calculeaza in pagina (js/pontaj.js), cu perioada in care cade data zilei, pentru ca sarbatorile legale sunt in cod.
-- Toate scrierile trec prin functiile de mai jos.
-- Se ruleaza o singura data, dupa 0009: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- felul portofelului

-- Constrangerea din 0007 admite doar 'personal' si 'group'; se inlocuieste (numele ei e cel dat de baza, deci se cauta).
do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.wallets'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%' loop
    execute format('alter table public.wallets drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.wallets add constraint wallets_kind_check check (kind in ('personal', 'group', 'time'));

-- ---------------------------------------------------------------- tabele

-- Configurarile, cu istoric: o perioada tine de la `valid_from` pana la urmatoarea; prima acopera si zilele dinaintea ei.
create table public.time_settings (
  id               uuid primary key default gen_random_uuid(),
  wallet_id        uuid not null references public.wallets (id) on delete cascade,
  valid_from       date not null,
  day_minutes      integer not null check (day_minutes between 1 and 1440),      -- norma pe zi, in minute
  hourly_rate      numeric(14, 2) check (hourly_rate is null or hourly_rate >= 0), -- tariful pe ora, in moneda portofelului; optional
  overtime_percent numeric(6, 2) not null default 100 check (overtime_percent between 100 and 1000), -- 100 = acelasi tarif
  start_time       time,                                                         -- inceputul intervalului precompletat
  created_by       uuid default auth.uid() references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_by       uuid references auth.users (id),
  updated_at       timestamptz not null default now(),
  unique (wallet_id, valid_from)
);

-- Zilele: lucrate (kind = work, cu timpul in minute) sau libere (kind = off: concediu, medical, alt motiv; fara timp).
create table public.time_days (
  id         uuid primary key default gen_random_uuid(),   -- poate fi generat si pe telefon
  wallet_id  uuid not null references public.wallets (id) on delete cascade,
  date       date not null,
  kind       text not null default 'work' check (kind in ('work', 'off')),
  minutes    integer not null check (minutes between 0 and 1440),
  start_time time,                                           -- intervalul este informativ
  end_time   time,
  off_reason text check (off_reason in ('leave', 'sick', 'other')),
  note       text,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                                    -- stergere logica
  check ((kind = 'work' and minutes > 0 and off_reason is null)
      or (kind = 'off' and minutes = 0 and off_reason is not null and start_time is null and end_time is null))
);
-- Cel mult un pontaj (nesters) pe zi si portofel.
create unique index time_days_wallet_date_idx on public.time_days (wallet_id, date) where deleted_at is null;

-- ---------------------------------------------------------------- jurnal si date de modificare

create trigger time_settings_updated before update on public.time_settings for each row execute function public.set_updated_at();
create trigger time_days_updated     before update on public.time_days     for each row execute function public.set_updated_at();

create trigger time_settings_audit after insert or update or delete on public.time_settings for each row execute function public.write_audit();
create trigger time_days_audit     after insert or update or delete on public.time_days     for each row execute function public.write_audit();

-- ---------------------------------------------------------------- functii

create function public.is_time_member(p_wallet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wallet_members m join public.wallets w on w.id = m.wallet_id
    where m.wallet_id = p_wallet and m.user_id = (select auth.uid()) and w.kind = 'time'
  );
$$;

-- Creeaza un portofel de timp; cel care il creeaza este administrator. Prima perioada de configurare porneste azi
-- (si acopera si zilele dinainte).
create function public.create_time_wallet(p_name text, p_display_name text, p_currency text, p_day_minutes integer,
                                          p_hourly_rate numeric, p_start_time time)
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
    raise exception 'Scrie numele portofelului si numele tau.';
  end if;
  if coalesce(p_currency, '') !~ '^[A-Z]{3}$' then
    raise exception 'Moneda trebuie sa fie un cod de trei litere (RON, EUR ...).';
  end if;
  if p_day_minutes is null or p_day_minutes < 1 or p_day_minutes > 1440 then
    raise exception 'Norma pe zi trebuie sa fie intre 0:01 si 24:00.';
  end if;
  if p_hourly_rate is not null and (p_hourly_rate < 0 or p_hourly_rate <> round(p_hourly_rate, 2)) then
    raise exception 'Tariful pe ora trebuie sa fie pozitiv, cu cel mult doua zecimale.';
  end if;
  insert into public.wallets (name, base_currency, kind, created_by) values (trim(p_name), p_currency, 'time', v_user)
    returning id into v_wallet;
  insert into public.wallet_members (wallet_id, user_id, display_name, role) values (v_wallet, v_user, trim(p_display_name), 'admin');
  insert into public.time_settings (wallet_id, valid_from, day_minutes, hourly_rate, start_time)
    values (v_wallet, current_date, p_day_minutes, p_hourly_rate, p_start_time);
  return v_wallet;
end;
$$;

-- Adauga o perioada de configurare (p_id gol) sau corecteaza una. Doar administratorul.
create function public.save_time_settings(p_wallet uuid, p_id uuid, p_valid_from date, p_day_minutes integer,
                                          p_hourly_rate numeric, p_overtime_percent numeric, p_start_time time)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      uuid := p_id;
  v_percent numeric := coalesce(p_overtime_percent, 100);
begin
  if not public.is_time_member(p_wallet) or not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul portofelului schimba configurarea.';
  end if;
  if p_valid_from is null then
    raise exception 'Alege data de la care este valabila configurarea.';
  end if;
  if p_day_minutes is null or p_day_minutes < 1 or p_day_minutes > 1440 then
    raise exception 'Norma pe zi trebuie sa fie intre 0:01 si 24:00.';
  end if;
  if p_hourly_rate is not null and (p_hourly_rate < 0 or p_hourly_rate <> round(p_hourly_rate, 2)) then
    raise exception 'Tariful pe ora trebuie sa fie pozitiv, cu cel mult doua zecimale.';
  end if;
  if v_percent < 100 or v_percent > 1000 then
    raise exception 'Sporul pentru suplimentare trebuie sa fie intre 100%% si 1000%%.';
  end if;
  if exists (select 1 from public.time_settings s where s.wallet_id = p_wallet and s.valid_from = p_valid_from
             and s.id is distinct from v_id) then
    raise exception 'Exista deja o configurare care incepe la %.', to_char(p_valid_from, 'DD.MM.YYYY');
  end if;

  if v_id is null then
    insert into public.time_settings (wallet_id, valid_from, day_minutes, hourly_rate, overtime_percent, start_time)
      values (p_wallet, p_valid_from, p_day_minutes, p_hourly_rate, v_percent, p_start_time) returning id into v_id;
  else
    if not exists (select 1 from public.time_settings s where s.id = v_id and s.wallet_id = p_wallet) then
      raise exception 'Configurarea nu exista in acest portofel.';
    end if;
    -- se rescrie doar daca s-a schimbat ceva, ca jurnalul sa ramana usor de citit
    update public.time_settings
      set valid_from = p_valid_from, day_minutes = p_day_minutes, hourly_rate = p_hourly_rate, overtime_percent = v_percent,
          start_time = p_start_time, updated_by = auth.uid()
      where id = v_id
        and (valid_from, day_minutes, hourly_rate, overtime_percent, start_time)
            is distinct from (p_valid_from, p_day_minutes, p_hourly_rate, v_percent, p_start_time);
  end if;
  return v_id;
end;
$$;

-- Sterge o perioada de configurare (zilele din ea trec pe perioada dinainte). Ultima ramasa nu se sterge.
create function public.delete_time_settings(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet uuid;
begin
  select wallet_id into v_wallet from public.time_settings where id = p_id;
  if v_wallet is null or not public.is_time_member(v_wallet) or not public.is_wallet_admin(v_wallet) then
    raise exception 'Configurarea nu exista sau nu o poti sterge.';
  end if;
  if (select count(*) from public.time_settings s where s.wallet_id = v_wallet) <= 1 then
    raise exception 'Portofelul are nevoie de cel putin o configurare; corecteaz-o pe aceasta.';
  end if;
  delete from public.time_settings where id = p_id;
end;
$$;

-- Ponteaza o zi (p_id nou) sau corecteaza un pontaj (p_id existent). Orice membru al portofelului.
-- p_kind = work: p_minutes = timpul lucrat; p_kind = off: zi libera, cu p_off_reason (leave / sick / other).
create function public.save_time_day(p_wallet uuid, p_id uuid, p_date date, p_kind text, p_minutes integer,
                                     p_start time, p_end time, p_off_reason text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_id      uuid := coalesce(p_id, gen_random_uuid());
  v_note    text := nullif(trim(coalesce(p_note, '')), '');
  v_minutes integer := p_minutes;
  v_start   time := p_start;
  v_end     time := p_end;
  v_reason  text := p_off_reason;
  v_old     public.time_days%rowtype;
begin
  if not public.is_time_member(p_wallet) then
    raise exception 'Nu esti membru al acestui portofel de timp.';
  end if;
  if p_date is null then
    raise exception 'Alege ziua.';
  end if;
  if p_kind = 'work' then
    if v_minutes is null or v_minutes < 1 or v_minutes > 1440 then
      raise exception 'Timpul lucrat trebuie sa fie intre 0:01 si 24:00.';
    end if;
    v_reason := null;
  elsif p_kind = 'off' then
    if v_reason is null or v_reason not in ('leave', 'sick', 'other') then
      raise exception 'Alege motivul zilei libere.';
    end if;
    v_minutes := 0; v_start := null; v_end := null;
  else
    raise exception 'Fel de zi necunoscut: %.', p_kind;
  end if;
  if exists (select 1 from public.time_days d where d.wallet_id = p_wallet and d.date = p_date and d.deleted_at is null
             and d.id <> v_id) then
    raise exception 'Ziua de % este deja pontata; corecteaza pontajul existent.', to_char(p_date, 'DD.MM.YYYY');
  end if;

  select * into v_old from public.time_days where id = v_id;
  if found then
    if v_old.wallet_id <> p_wallet then
      raise exception 'Pontajul nu este in acest portofel.';
    end if;
    if v_old.deleted_at is not null then
      raise exception 'Pontajul a fost sters intre timp.';
    end if;
    update public.time_days
      set date = p_date, kind = p_kind, minutes = v_minutes, start_time = v_start, end_time = v_end, off_reason = v_reason,
          note = v_note, updated_by = v_user
      where id = v_id
        and (date, kind, minutes, start_time, end_time, off_reason, note)
            is distinct from (p_date, p_kind, v_minutes, v_start, v_end, v_reason, v_note);
  else
    insert into public.time_days (id, wallet_id, date, kind, minutes, start_time, end_time, off_reason, note)
      values (v_id, p_wallet, p_date, p_kind, v_minutes, v_start, v_end, v_reason, v_note);
  end if;
  return v_id;
end;
$$;

-- Stergere logica: ziua redevine nepontata, pontajul ramane in baza si in jurnal.
create function public.delete_time_day(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet uuid;
begin
  select wallet_id into v_wallet from public.time_days where id = p_id and deleted_at is null;
  if v_wallet is null or not public.is_time_member(v_wallet) then
    raise exception 'Pontajul nu exista sau nu il poti sterge.';
  end if;
  update public.time_days set deleted_at = now(), updated_by = auth.uid() where id = p_id;
end;
$$;

-- Sterge definitiv un portofel de timp, cu tot ce contine (jurnalul ramane). Doar administratorul.
create function public.delete_time_wallet(p_wallet uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_time_member(p_wallet) or not public.is_wallet_admin(p_wallet) then
    raise exception 'Doar administratorul portofelului il poate sterge.';
  end if;
  delete from public.time_days      where wallet_id = p_wallet;
  delete from public.time_settings  where wallet_id = p_wallet;
  delete from public.wallet_invites where wallet_id = p_wallet;
  delete from public.wallets        where id = p_wallet and kind = 'time';
end;
$$;

-- ---------------------------------------------------------------- acces

alter table public.time_settings enable row level security;
alter table public.time_days     enable row level security;

revoke all on public.time_settings, public.time_days from anon;
grant select on public.time_settings, public.time_days to authenticated; -- scrierea doar prin functii

create policy time_settings_select on public.time_settings for select to authenticated using (public.is_wallet_member(wallet_id));
create policy time_days_select     on public.time_days     for select to authenticated using (public.is_wallet_member(wallet_id));

revoke all on function public.is_time_member(uuid), public.create_time_wallet(text, text, text, integer, numeric, time),
  public.save_time_settings(uuid, uuid, date, integer, numeric, numeric, time), public.delete_time_settings(uuid),
  public.save_time_day(uuid, uuid, date, text, integer, time, time, text, text), public.delete_time_day(uuid),
  public.delete_time_wallet(uuid) from public, anon;
grant execute on function public.is_time_member(uuid), public.create_time_wallet(text, text, text, integer, numeric, time),
  public.save_time_settings(uuid, uuid, date, integer, numeric, numeric, time), public.delete_time_settings(uuid),
  public.save_time_day(uuid, uuid, date, text, integer, time, time, text, text), public.delete_time_day(uuid),
  public.delete_time_wallet(uuid) to authenticated;
