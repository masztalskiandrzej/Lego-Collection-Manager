-- LEGO Collection Manager: initial schema (Firestore -> Supabase)

-- Profiles ------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  language text default 'pl',
  created_at timestamptz not null default now(),
  last_login timestamptz
);

alter table public.profiles enable row level security;

create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Items (sets + minifigures) -----------------------------------------------
create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('set', 'minifigure')),
  number text,
  name text not null,
  theme text,
  year int,
  status text check (status in ('owned', 'wishlist', 'sold')),
  piece_count int,
  price_paid numeric(12,2) default 0,
  market_value numeric(12,2),
  condition text,
  location text,
  notes text,
  image_path text,
  image_url text,
  extra jsonb not null default '{}'::jsonb,
  legacy_id text,
  date_added date not null default current_date,
  updated_at timestamptz not null default now()
);

create index items_user_type_date_idx on public.items (user_id, type, date_added desc);
create unique index items_user_legacy_idx on public.items (user_id, legacy_id) where legacy_id is not null;

alter table public.items enable row level security;

create policy "items: select own" on public.items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "items: insert own" on public.items
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "items: update own" on public.items
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "items: delete own" on public.items
  for delete to authenticated using (user_id = (select auth.uid()));

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger items_touch_updated_at
  before update on public.items
  for each row execute function public.touch_updated_at();

-- Storage: item images, one folder per user ---------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-images', 'item-images', false, 2097152,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "item-images: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'item-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "item-images: insert own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'item-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "item-images: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'item-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "item-images: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'item-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
