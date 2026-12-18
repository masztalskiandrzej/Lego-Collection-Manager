-- Skaner kodów kreskowych został usunięty z aplikacji (zostaje rozpoznawanie ze zdjęcia),
-- więc wspólna lista kodów EAN -> numer zestawu nie jest już potrzebna.
drop table if exists public.barcodes;
