-- 0011_pontaj_program.sql
-- Pontaj: al treilea fel de zi, „programat” (kind = plan), pe langa zi lucrata (work) si zi libera (off).
-- O zi programata tine doar intervalul (de la - pana la) si, optional, nota: este programul unei zile de azi sau
-- viitoare, nu timp lucrat. Nu intra in timpul lucrat, in sold sau in venit (calculele sunt in js/pontaj.js).
-- `minutes` tine durata intervalului, calculata aici din cele doua ore, ca sa nu poata fi scrisa altfel.
-- Ramane cel mult un rand (nesters) pe zi si portofel: pontarea unei zile programate corecteaza randul ei
-- (kind trece din plan in work), nu adauga altul. Programul nu devine niciodata singur pontaj.
-- Se ruleaza o singura data, dupa 0010: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- constrangerile tabelului

-- Cele doua constrangeri din 0010 care pomenesc `kind` (lista de feluri si regula pe fel) se inlocuiesc; numele lor
-- sunt cele date de baza, deci se cauta.
do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.time_days'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%' loop
    execute format('alter table public.time_days drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.time_days add constraint time_days_kind_check check (kind in ('work', 'off', 'plan'));
alter table public.time_days add constraint time_days_kind_rule_check check (
     (kind = 'work' and minutes > 0 and off_reason is null)
  or (kind = 'off'  and minutes = 0 and off_reason is not null and start_time is null and end_time is null)
  or (kind = 'plan' and minutes > 0 and off_reason is null and start_time is not null and end_time is not null));

-- ---------------------------------------------------------------- functia de pontare

-- Ponteaza o zi (p_id nou) sau corecteaza un pontaj (p_id existent). Orice membru al portofelului.
-- p_kind = work: p_minutes = timpul lucrat; p_kind = off: zi libera, cu p_off_reason (leave / sick / other);
-- p_kind = plan: zi programata, cu p_start si p_end (p_minutes nu conteaza: durata se calculeaza din interval;
-- un sfarsit mai mic decat inceputul inseamna ca intervalul trece de miezul noptii). Programul se scrie doar pentru
-- azi sau o zi viitoare; „azi” se judeca larg (o zi in urma), pentru ca baza lucreaza in UTC, nu la ora telefonului.
-- Aceeasi semnatura ca in 0010, deci drepturile de executie raman.
create or replace function public.save_time_day(p_wallet uuid, p_id uuid, p_date date, p_kind text, p_minutes integer,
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
  elsif p_kind = 'plan' then
    if v_start is null or v_end is null or v_start = v_end then
      raise exception 'O zi programata are nevoie de interval: de la ce ora pana la ce ora.';
    end if;
    if p_date < current_date - 1 then
      raise exception 'Programul se scrie doar pentru azi sau o zi viitoare; o zi trecuta se ponteaza.';
    end if;
    v_minutes := ((extract(epoch from (v_end - v_start))::integer / 60) + 1440) % 1440;
    v_reason := null;
  else
    raise exception 'Fel de zi necunoscut: %.', p_kind;
  end if;
  if exists (select 1 from public.time_days d where d.wallet_id = p_wallet and d.date = p_date and d.deleted_at is null
             and d.id <> v_id) then
    raise exception 'Ziua de % are deja un pontaj sau un program; corecteaza-l pe acela.', to_char(p_date, 'DD.MM.YYYY');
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
