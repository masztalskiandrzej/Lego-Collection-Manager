-- Wspólna lista kodów kreskowych z pudełek: kod EAN/UPC -> numer zestawu.
--
-- Skaner w aplikacji („📷 Zeskanuj zestaw”) najpierw szuka kodu tutaj, a dopiero
-- potem w zewnętrznej bazie (UPCitemdb przez Worker /api/barcode).
-- Po dodaniu zestawu ze skanera aplikacja zapisuje parę kod -> numer, więc numer
-- wpisany raz ręcznie działa potem dla każdego zalogowanego użytkownika.
-- Każdy zalogowany może czytać i dodawać; poprawić wiersz może tylko jego autor.

create table public.barcodes (
  code text primary key check (code ~ '^[0-9]{8,14}$'),
  set_number text not null check (set_number ~ '^[0-9A-Za-z]{2,12}(-[0-9]{1,2})?$'),
  source text not null default 'user' check (source in ('user', 'upcitemdb', 'qr')),
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.barcodes enable row level security;

create policy "barcodes: select" on public.barcodes
  for select to authenticated using (true);
create policy "barcodes: insert own" on public.barcodes
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "barcodes: update own" on public.barcodes
  for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));
