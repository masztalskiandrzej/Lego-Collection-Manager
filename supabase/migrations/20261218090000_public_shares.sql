-- Publiczne udostępnianie kolekcji (przycisk „Wygeneruj publiczny link” i kod QR)
--
-- Właściciel tworzy jeden token na typ kolekcji (zestawy / figurki).
-- Każdy, kto zna token, może przez funkcję get_shared_collection obejrzeć
-- tę kolekcję bez logowania. Ceny, lokalizacja i notatki nie są zwracane.
-- Usunięcie wiersza z shares wyłącza link.

create table public.shares (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  collection_type text not null check (collection_type in ('set', 'minifigure')),
  created_at timestamptz not null default now(),
  unique (user_id, collection_type)
);

alter table public.shares enable row level security;

create policy "shares: select own" on public.shares
  for select to authenticated using (user_id = (select auth.uid()));
create policy "shares: insert own" on public.shares
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "shares: delete own" on public.shares
  for delete to authenticated using (user_id = (select auth.uid()));

-- Kolekcja po tokenie (dla strony public.html, także bez logowania)
create function public.get_shared_collection(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.token is null then null else jsonb_build_object(
    'type', s.collection_type,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', i.number,
        'name', i.name,
        'theme', i.theme,
        'year', i.year,
        'status', i.status,
        'piece_count', i.piece_count,
        'condition', i.condition,
        'image_path', i.image_path,
        'image_url', i.image_url
      ) order by i.date_added desc, i.name)
      from public.items i
      where i.user_id = s.user_id and i.type = s.collection_type
        and coalesce(i.status, 'owned') <> 'sold'
    ), '[]'::jsonb)
  ) end
  from (select 1) d
  left join public.shares s on s.token = p_token;
$$;

revoke execute on function public.get_shared_collection(text) from public;
grant execute on function public.get_shared_collection(text) to anon, authenticated;

-- Czy zdjęcie należy do udostępnionej kolekcji (używane przez politykę storage)
create function public.is_shared_image(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.items i
    join public.shares s on s.user_id = i.user_id and s.collection_type = i.type
    where i.image_path = p_name
      and coalesce(i.status, 'owned') <> 'sold'
  );
$$;

revoke execute on function public.is_shared_image(text) from public;
grant execute on function public.is_shared_image(text) to anon, authenticated;

create policy "item-images: read shared" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'item-images' and public.is_shared_image(name));
