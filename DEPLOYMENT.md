# Wdrożenie — LEGO Collection Manager (Supabase)

Backend działa w Supabase (projekt `lego-collection-manager`, eu-central-1, plan Free). Frontend to statyczne pliki bez kroku budowania.

## Backend (Supabase)

Wszystko jest już utworzone w projekcie. Pliki w repo są źródłem prawdy:

- `supabase/migrations/*.sql` — tabele `profiles` i `items`, polityki RLS, bucket `item-images`
- `supabase/functions/lookup-lego-item/` — Edge Function do Rebrickable

Ręczne kroki w panelu Supabase:

1. **Edge Functions → Secrets**: `REBRICKABLE_API_KEY` = klucz z rebrickable.com
2. **Authentication → URL Configuration**: Site URL = adres produkcyjny; Redirect URLs = adres produkcyjny + `http://localhost:8765/**`
3. **Authentication → Emails → SMTP** (zalecane): własny SMTP, np. Resend (`smtp.resend.com`, port 465, użytkownik `resend`, hasło = klucz API Resend)

## Hosting

Do czasu przejścia na Cloudflare strona może dalej działać na Firebase Hosting (same pliki statyczne):

```bash
firebase deploy --only hosting
```

Docelowo: Cloudflare (Workers ze statycznymi plikami) — do ustalenia.

## Migracja danych z Firebase

Patrz `tools/migrate-firebase-to-supabase/migrate.mjs` (instrukcja na górze pliku). Najpierw `--dry-run`, potem właściwe uruchomienie. Firebase jest tylko czytany.

Po migracji każdy użytkownik ustawia nowe hasło przez „Nie pamiętasz hasła?” na stronie logowania (hasła z Firebase nie da się przenieść).

## Cloudflare (Workers + static assets)

Konfiguracja jest w repo: `wrangler.jsonc`, `worker/index.js`, `_headers`, `.assetsignore`.

- Pliki strony serwuje Cloudflare bezpośrednio. Pliki z `.assetsignore` (kod Supabase, narzędzia, dokumentacja) nie są publikowane.
- `worker/index.js` ma zadanie cron (codziennie 6:00 UTC), które odpytuje Supabase, żeby darmowy projekt nie był wstrzymywany.
- `worker/index.js` obsługuje też `/api/rates` (kursy USD→PLN/EUR z EBC, zapas NBP) i `/api/set-value?number=75192&currency=PLN` (wycena z badge'a BrickEconomy). Na lokalnym serwerze (`start-server`) tych adresów nie ma, więc automatyczna wycena działa dopiero po wdrożeniu (albo z `npx wrangler dev`).
- `_headers`: krótki cache dla JS/CSS (5 min), żeby poprawki szybko docierały.

Pierwsze podłączenie (raz, w panelu Cloudflare):

1. Workers & Pages → Create → Import a repository → wybierz `Lego-Collection-Manager`.
2. Build command: puste. Deploy command: `npx wrangler deploy`. Gałąź produkcyjna: `master`.
3. Po wdrożeniu adres to `https://lego-collection-manager.<twoja-subdomena>.workers.dev`.
4. Ten adres wpisz w Supabase → Authentication → URL Configuration (Site URL i Redirect URLs, z `/**` na końcu).
