-- 0009_grup_poze.sql
-- Poze atasate cheltuielilor din grupuri (bonuri, chitante). Fisierele stau in spatiul de fisiere privat „receipts”
-- (Supabase Storage), cu calea <grup>/<cheltuiala>/<id>.jpg; tabelul group_photos tine cine a adaugat poza si cand
-- (si intra in jurnal). Poza se micsoreaza in browser inainte de trimitere (latura mare 1600 px, JPEG).
-- Le vad doar membrii grupului; orice membru adauga sau scoate o poza (scoaterea este logica: fisierul ramane);
-- fisierele se sterg definitiv doar odata cu grupul, de catre administrator.
-- Se ruleaza o singura data, dupa 0008: SQL Editor -> lipeste tot fisierul -> Run.

-- ---------------------------------------------------------------- spatiul de fisiere

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Portofelul din calea unui fisier („<uuid>/...”); null pentru orice alta forma, ca regulile sa refuze fara erori.
create function public.receipt_wallet(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
              then split_part(p_name, '/', 1)::uuid end;
$$;

create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_wallet_member(public.receipt_wallet(name)));
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_group_member(public.receipt_wallet(name)));
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_group_member(public.receipt_wallet(name)) and public.is_wallet_admin(public.receipt_wallet(name)));

-- ---------------------------------------------------------------- pozele cheltuielilor

create table public.group_photos (
  id         uuid primary key default gen_random_uuid(),
  wallet_id  uuid not null,
  entry_id   uuid not null,
  path       text not null unique,
  size_bytes integer check (size_bytes > 0),
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,                                   -- scoasa din cheltuiala (fisierul ramane)
  foreign key (wallet_id, entry_id) references public.group_entries (wallet_id, id) on delete cascade,
  check (path like wallet_id::text || '/' || entry_id::text || '/%')
);
create index group_photos_entry_idx on public.group_photos (entry_id);

create trigger group_photos_audit after insert or update or delete on public.group_photos
  for each row execute function public.write_audit();

alter table public.group_photos enable row level security;
revoke all on public.group_photos from anon;
grant select, insert on public.group_photos to authenticated;
grant update (deleted_at) on public.group_photos to authenticated;   -- doar scoaterea logica

create policy group_photos_select on public.group_photos for select to authenticated
  using (public.is_wallet_member(wallet_id));
create policy group_photos_insert on public.group_photos for insert to authenticated
  with check (public.is_group_member(wallet_id) and created_by = auth.uid());
create policy group_photos_update on public.group_photos for update to authenticated
  using (public.is_group_member(wallet_id)) with check (public.is_group_member(wallet_id));

revoke all on function public.receipt_wallet(text) from public, anon;
grant execute on function public.receipt_wallet(text) to authenticated;
