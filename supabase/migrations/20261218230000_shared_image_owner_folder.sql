-- Ściślejsza reguła dla zdjęć w udostępnionej kolekcji.
--
-- Wcześniej wystarczyło, że jakikolwiek przedmiot w udostępnionej kolekcji
-- miał image_path równe nazwie pliku. Ktoś mógł więc wpisać w swoim
-- przedmiocie ścieżkę do cudzego zdjęcia, udostępnić kolekcję i pobrać
-- to zdjęcie. Teraz plik musi leżeć w folderze właściciela przedmiotu
-- ({userId}/...), czyli tym samym, który pilnują polityki "item-images: * own".

create or replace function public.is_shared_image(p_name text)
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
      and (storage.foldername(p_name))[1] = i.user_id::text
      and coalesce(i.status, 'owned') <> 'sold'
  );
$$;

revoke execute on function public.is_shared_image(text) from public;
grant execute on function public.is_shared_image(text) to anon, authenticated;
