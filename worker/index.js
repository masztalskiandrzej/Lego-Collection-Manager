/**
 * Cloudflare Worker: LEGO Collection Manager
 *
 * - Pliki strony (HTML/CSS/JS/obrazki) serwuje Cloudflare jako static assets,
 *   zanim ten kod w ogóle się uruchomi. fetch() obsługuje tylko adresy,
 *   dla których nie ma pliku.
 * - scheduled() raz dziennie wysyła drobne zapytanie do Supabase, żeby darmowy
 *   projekt nie został wstrzymany po 7 dniach bez ruchu.
 */

const SUPABASE_URL = 'https://oscjielqlfgdhfugspzm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TiUIqq3kZtcdRg2Kr65b5A_-kjFFkqA';

export default {
    async fetch(request, env) {
        return env.ASSETS.fetch(request);
    },

    async scheduled(controller, env, ctx) {
        ctx.waitUntil(
            fetch(`${SUPABASE_URL}/rest/v1/items?select=id&limit=1`, {
                headers: { apikey: SUPABASE_PUBLISHABLE_KEY }
            }).then((res) => {
                console.log(`Supabase keep-alive: HTTP ${res.status}`);
            })
        );
    }
};
