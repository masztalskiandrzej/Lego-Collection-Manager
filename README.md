# LEGO Collection Manager

Aplikacja webowa do zarządzania kolekcją LEGO - setów i minifigurek. Zbudowana w czystym HTML/CSS/JavaScript z wykorzystaniem Supabase jako backendu (Postgres, Auth, Storage, Edge Functions).

![Version](https://img.shields.io/badge/version-1.0.0-blue)
![Supabase](https://img.shields.io/badge/Supabase-free-3ECF8E)
![License](https://img.shields.io/badge/license-MIT-green)

---

## Spis treści

- [Funkcjonalności](#funkcjonalności)
- [Technologie](#technologie)
- [Wymagania](#wymagania)
- [Instalacja](#instalacja)
- [Konfiguracja Supabase](#konfiguracja-supabase)
- [Uruchomienie](#uruchomienie)
- [Struktura projektu](#struktura-projektu)
- [Użytkowanie](#użytkowanie)
- [Screenshots](#screenshots)
- [Rozwiązywanie problemów](#rozwiązywanie-problemów)

---

## Funkcjonalności

### Zarządzanie kolekcją
- **Dwie kategorie**: Sety LEGO i Minifigurki
- **CRUD**: Dodawanie, edycja, usuwanie i przeglądanie elementów
- **Upload zdjęć**: Możliwość dodawania zdjęć do każdego elementu
- **AI Vision**: Rozpoznawanie numeru seta/minifigurki ze zdjęcia
- **Import z LEGO.com**: Automatyczne pobieranie danych i obrazów ze strony LEGO.com

### Wyszukiwanie i filtrowanie
- **Wyszukiwanie**: Szybkie wyszukiwanie po nazwie, numerze, theme
- **Filtry**: Status (owned/wishlist/sold), kondycja, theme, rok
- **Sortowanie**: Po nazwie, numerze, roku, cenie, dacie dodania
- **Widoki**: Grid lub lista

### System użytkowników
- **Rejestracja**: Z potwierdzeniem emaila (link w mailu)
- **Logowanie**: Supabase Auth, z resetem hasła przez email
- **Chmura**: Dane w Postgresie (Supabase), zdjęcia w Supabase Storage
- **Prywatność**: Każdy użytkownik widzi tylko swoje dane

### Dodatkowe funkcje
- **Buy Links**: Szybkie linki do BrickLink, Allegro, Amazon
- **Statystyki**: Podsumowanie kolekcji (ilość, wartość)
- **Responsywność**: Działa na desktopie, tablecie i telefonie
- **Offline fallback**: Lokalne przechowywanie gdy brak internetu

---

## Technologie

| Kategoria | Technologia |
|-----------|-------------|
| Frontend | HTML5, CSS3, JavaScript ES6+ |
| Backend | Supabase (Auth, Postgres z Row Level Security, Storage, Edge Functions) |
| Dane LEGO | Rebrickable API (przez Edge Function `lookup-lego-item`) |

**Bez zewnętrznych frameworków** - czysty vanilla JS dla maksymalnej wydajności.

---

## Wymagania

### Wymagania minimalne
- Przeglądarka: Chrome 90+, Firefox 88+, Safari 14+, Edge 90+
- Połączenie internetowe (do synchronizacji z Supabase)

### Do uruchomienia lokalnego serwera
- **Python 3.x** (do prostego serwera HTTP) lub
- **Node.js 16+** (do live-server) lub
- **Dowolny serwer HTTP** (np. XAMPP, WAMP)

### Backend
- Projekt Supabase (darmowy plan wystarczy) — konfiguracja w `js/shared/supabase-config.js`

---

## Instalacja

### 1. Sklonuj repozytorium

```bash
git clone https://github.com/masztalskiandrzej/Lego-Collection-Manager.git
cd Lego-Collection-Manager
```

### 2. Struktura po sklonowaniu

```
Lego-Collection-Manager/
├── index.html              # Strona główna
├── login.html              # Strona logowania
├── sets.html               # Kolekcja setów
├── minifigs.html           # Kolekcja minifigurek
├── css/
│   ├── styles.css          # Główne style
│   ├── home.css            # Style strony głównej
│   └── login.css           # Style logowania
├── js/
│   ├── sets/               # Moduły dla setów
│   │   ├── app.js
│   │   ├── storage.js
│   │   ├── ui.js
│   │   └── data.js
│   ├── minifigs/           # Moduły dla minifigurek
│   │   ├── app.js
│   │   ├── storage.js
│   │   ├── ui.js
│   │   └── data.js
│   ├── shared/             # Wspólne moduły
│   │   ├── supabase-config.js
│   │   ├── auth.js
│   │   ├── supabase-storage.js
│   │   ├── ai-vision.js
│   │   └── buy-links.js
│   └── login.js            # Logika logowania
├── images/                 # Ikony i zasoby graficzne
├── supabase/               # Migracje SQL i Edge Functions
├── tools/                  # Jednorazowa migracja z Firebase
├── firebase.json           # Hosting Firebase (do czasu przejścia na Cloudflare)
└── README.md
```

---

## Konfiguracja Supabase

Aplikacja używa projektu Supabase `lego-collection-manager` (region eu-central-1). Adres i klucz publiczny są w `js/shared/supabase-config.js` — są jawne z założenia, dane chronią polityki Row Level Security.

| Element | Gdzie |
|---------|-------|
| Schemat bazy, RLS, bucket na zdjęcia | `supabase/migrations/` |
| Proxy do Rebrickable (Auto-Fill, figurki z zestawu) | `supabase/functions/lookup-lego-item/` (sekret `REBRICKABLE_API_KEY`) |
| Jednorazowa migracja z Firebase | `tools/migrate-firebase-to-supabase/` |

Ustawienia w panelu Supabase (Authentication → URL Configuration): **Site URL** i **Redirect URLs** muszą wskazywać adres, pod którym działa aplikacja (np. `http://localhost:8765/**` i adres produkcyjny), inaczej linki z maili (potwierdzenie konta, reset hasła) nie wrócą do aplikacji.

Do wysyłki maili w produkcji podłącz własny SMTP (Authentication → Emails → SMTP), np. Resend — wbudowany mailer Supabase ma bardzo niski limit.

---

## Uruchomienie

### Metoda 1: Python (najprostsza)

```bash
# W katalogu projektu
python -m http.server 8000
```

Otwórz przeglądarkę: `http://localhost:8000`

### Metoda 2: Node.js z live-server

```bash
# Instalacja live-server globalnie
npm install -g live-server

# Uruchomienie
live-server
```

Przeglądarka otworzy się automatycznie.

### Metoda 3: Skrypty pomocnicze (Windows)

W projekcie znajdują się gotowe skrypty:

**PowerShell:**
```powershell
.\start-server.ps1
```

**Batch:**
```cmd
start-server.bat
```

### Metoda 4: Bezpośrednio w przeglądarce

> **Uwaga:** Niektóre funkcje (ES6 modules) mogą nie działać przy otwieraniu plików bezpośrednio (`file://` protocol). Zalecane jest użycie lokalnego serwera.

---

## Struktura projektu

### Główne pliki HTML

| Plik | Opis |
|------|------|
| `index.html` | Strona główna z panelami wyboru kategorii |
| `login.html` | Strona logowania i rejestracji |
| `sets.html` | Pełna aplikacja do zarządzania setami |
| `minifigs.html` | Pełna aplikacja do zarządzania minifigurkami |

### Moduły JavaScript

#### `/js/shared/` - Wspólne moduły

| Moduł | Funkcja |
|-------|---------|
| `supabase-config.js` | Konfiguracja klienta Supabase |
| `auth.js` | Autentykacja (login, register, verify) |
| `supabase-storage.js` | Operacje CRUD na tabeli `items` i zdjęcia w Storage |
| `ai-vision.js` | Integracja z OpenAI Vision API |
| `buy-links.js` | Generowanie linków do sklepów |

#### `/js/sets/` i `/js/minifigs/` - Moduły per kategoria

| Moduł | Funkcja |
|-------|---------|
| `app.js` | Główna logika aplikacji, event handlers |
| `storage.js` | Adapter storage (Firestore/localStorage) |
| `ui.js` | Renderowanie interfejsu użytkownika |
| `data.js` | Przykładowe dane początkowe |

### Style CSS

| Plik | Opis |
|------|------|
| `styles.css` | Główne style aplikacji |
| `home.css` | Style strony głównej (panele) |
| `login.css` | Style strony logowania |

---

## Użytkowanie

### Pierwsza wizyta

1. Otwórz aplikację w przeglądarce
2. Kliknij **"Zarejestruj się"**
3. Wprowadź email i hasło (min. 6 znaków)
4. Sprawdź email - otrzymasz 6-cyfrowy kod weryfikacyjny
5. Wprowadź kod i potwierdź
6. Zaloguj się swoimi danymi

### Dodawanie elementów

1. Na stronie głównej wybierz kategorię (Sets/Minifigures)
2. Kliknij przycisk **"+ Add Item"**
3. Wypełnij formularz:
   - **Nazwa** (wymagane)
   - **Numer** seta/figurki
   - **Theme** (np. Star Wars, City)
   - **Rok**
   - **Status** (owned/wishlist/sold)
   - **Cena** zapłacona
   - **Kondycja** (new/used/sealed)
   - **Lokalizacja**
   - **Notatki**
   - **Zdjęcie** (opcjonalnie)
4. Kliknij **"Save"**

### Import z LEGO.com

1. Kliknij **"🌐 Fetch from LEGO.com"**
2. Wklej URL produktu z lego.com
3. Aplikacja automatycznie pobierze:
   - Nazwę seta
   - Numer
   - Cenę
   - Liczbę części
   - Zdjęcie

### AI Vision (rozpoznawanie ze zdjęcia)

1. Kliknij **"🔍 AI Vision"**
2. Wybierz zdjęcie seta lub minifigurki
3. AI rozpozna numer produktu
4. Potwierdź i uzupełnij dane

### Wyszukiwanie i filtrowanie

- **Wyszukiwarka**: Wpisz fragment nazwy lub numer
- **Filtry**: Kliknij na filtr w sidebarze
- **Sortowanie**: Wybierz z dropdown'a (nazwa, rok, cena...)
- **Widok**: Przełącz między Grid/List

### Buy Links

1. Na karcie elementu kliknij **"🛒 Buy"**
2. Otworzy się modal z linkami do sklepów:
   - BrickLink (marketplace LEGO)
   - Allegro
   - Amazon

---

## Screenshots

### Strona główna
Panele wyboru kategorii z efektem hover.

### Kolekcja setów
Grid z kartami setów, filtry, wyszukiwarka.

### Formularz dodawania
Modal z wszystkimi polami i upload zdjęcia.

### Widok mobilny
Responsywny layout dostosowany do telefonów.

---

## Rozwiązywanie problemów

### Problem: "Nie udało się wczytać kolekcji"
Brak połączenia albo projekt Supabase jest wstrzymany. Darmowe projekty są wstrzymywane po 7 dniach bez ruchu — wznowisz go w panelu Supabase przyciskiem **Resume project**.

### Problem: Link z maila prowadzi na localhost:3000 albo zły adres
Ustaw **Site URL** i **Redirect URLs** w Supabase → Authentication → URL Configuration.

### Problem: Email weryfikacyjny nie przychodzi
Sprawdź SPAM. Wbudowany mailer Supabase wysyła tylko kilka maili na godzinę — podłącz własny SMTP.

### Problem: Auto-Fill nie działa
Sprawdź, czy w Supabase → Edge Functions → Secrets jest ustawiony `REBRICKABLE_API_KEY`.

### Problem: Aplikacja nie działa przy otwieraniu pliku bezpośrednio
Uruchom przez lokalny serwer HTTP (patrz „Uruchomienie”).

---

## Limity (darmowy plan Supabase)

| Zasób | Limit |
|-------|-------|
| Baza danych | 500 MB na projekt |
| Storage (zdjęcia) | 1 GB |
| Transfer | 5 GB / miesiąc |
| Edge Functions | 500 000 wywołań / miesiąc |
| Aktywne projekty | 2 |
| Wstrzymanie | po 7 dniach bez ruchu |

---

## Licencja

MIT License - możesz używać, modyfikować i dystrybuować.

---

## Autor

Projekt stworzony jako aplikacja do zarządzania osobistą kolekcją LEGO.

---

## Wsparcie

Masz pytania lub znalazłeś błąd? Utwórz [Issue](https://github.com/masztalskiandrzej/Lego-Collection-Manager/issues) na GitHubie.
