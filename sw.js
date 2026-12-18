/**
 * Service worker aplikacji na telefon (PWA).
 *
 * Celowo prosty: strona zawsze idzie z sieci (żeby poprawki docierały od razu),
 * a gdy nie ma internetu, zamiast błędu przeglądarki pokazuje się offline.html.
 * Dane kolekcji i tak są w Supabase, więc bez sieci nie da się ich pokazać.
 *
 * Przy zmianie listy plików w PRECACHE podbij VERSION.
 */
const VERSION = 'v2';
const CACHE = 'bcm-' + VERSION;
const PRECACHE = ['/offline.html', '/images/app-icon-192.png?v=2'];

self.addEventListener('install', (event) => {
    // Cloudflare przekierowuje /offline.html -> /offline; odpowiedzi po przekierowaniu nie wolno
    // podać przy nawigacji, więc zapisujemy jej „czystą” kopię.
    event.waitUntil(
        caches.open(CACHE)
            .then((c) => Promise.all(PRECACHE.map((url) =>
                fetch(url, { cache: 'reload' }).then((res) => {
                    if (!res.ok) throw new Error(url + ' ' + res.status);
                    const clean = res.redirected
                        ? res.blob().then((body) => new Response(body, { status: 200, headers: res.headers }))
                        : Promise.resolve(res);
                    return clean.then((r) => c.put(url, r));
                }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bcm-') && k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET' || req.mode !== 'navigate') return;
    if (new URL(req.url).origin !== self.location.origin) return;
    event.respondWith(
        fetch(req).catch(() => caches.match('/offline.html'))
    );
});
