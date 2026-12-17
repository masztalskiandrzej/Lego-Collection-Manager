/**
 * Supabase Configuration
 *
 * Projekt: lego-collection-manager (eu-central-1, plan Free)
 * URL i klucz publiczny (publishable) są jawne z założenia — dostęp do danych
 * chronią polityki Row Level Security w bazie (patrz supabase/migrations).
 *
 * Wymaga wcześniej załadowanego supabase-js (UMD), który udostępnia
 * window.supabase.createClient.
 */

const SUPABASE_URL = 'https://oscjielqlfgdhfugspzm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TiUIqq3kZtcdRg2Kr65b5A_-kjFFkqA';

// Nazwy funkcji używane w kodzie aplikacji -> nazwy Edge Functions w Supabase
const FUNCTION_NAMES = {
    lookupLegoItem: 'lookup-lego-item'
};

let supabaseClient = null;

function initSupabase() {
    if (supabaseClient) return true;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        return false;
    }
    try {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
        return true;
    } catch (error) {
        return false;
    }
}

/**
 * Wywołanie Edge Function w stylu "callable" (ten sam kształt co wcześniej
 * firebase.functions().httpsCallable), żeby kod aplikacji nie musiał się zmieniać:
 *   const lookup = window.getBackendFunctions().httpsCallable('lookupLegoItem');
 *   const { data } = await lookup({ itemNumber: '75192' });
 */
function getBackendFunctions() {
    if (!initSupabase()) return null;
    return {
        httpsCallable(name) {
            const slug = FUNCTION_NAMES[name] || name;
            return async function (payload) {
                const { data, error } = await supabaseClient.functions.invoke(slug, {
                    body: payload || {}
                });
                if (error) throw error;
                return { data };
            };
        }
    };
}

window.SUPABASE_URL = SUPABASE_URL;
window.initSupabase = initSupabase;
window.getSupabase = function () {
    initSupabase();
    return supabaseClient;
};
window.getBackendFunctions = getBackendFunctions;
