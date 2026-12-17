#!/usr/bin/env node
/**
 * JEDNORAZOWA MIGRACJA: Firebase (Auth + Firestore) -> Supabase
 *
 * Co robi:
 *  1. Czyta wszystkich użytkowników z Firebase Auth.
 *  2. Zakłada ich w Supabase Auth (ten sam e-mail, e-mail od razu potwierdzony,
 *     BEZ hasła - hasła Firebase nie da się przenieść; każdy ustawia nowe
 *     przez "Nie pamiętasz hasła?" na stronie logowania).
 *  3. Kopiuje sety i minifigurki z users/{uid}/setsCollection i minifigsCollection
 *     do tabeli public.items.
 *  4. Zdjęcia zapisane jako base64 wgrywa do bucketu "item-images".
 *
 * Bezpieczne do ponownego uruchomienia: rekordy już przeniesione (legacy_id)
 * są pomijane. Firebase NIE jest zmieniany - tylko czytany.
 *
 * Wymagania (na Twoim komputerze):
 *   - Node.js 20+
 *   - Klucz konta serwisowego Firebase (JSON):
 *     Firebase Console -> Project settings -> Service accounts -> Generate new private key
 *   - Klucz sekretny Supabase (sb_secret_...):
 *     Supabase Dashboard -> Project Settings -> API Keys -> Secret keys
 *
 * Uruchomienie (z tego folderu):
 *   npm install
 *   FIREBASE_SERVICE_ACCOUNT=./service-account.json \
 *   SUPABASE_SECRET_KEY=sb_secret_xxx \
 *   node migrate.mjs --dry-run        # tylko raport, nic nie zapisuje
 *   ... node migrate.mjs              # właściwa migracja
 *
 * Windows PowerShell:
 *   $env:FIREBASE_SERVICE_ACCOUNT=".\service-account.json"
 *   $env:SUPABASE_SECRET_KEY="sb_secret_xxx"
 *   node migrate.mjs --dry-run
 *
 * NIE commituj plików z kluczami (service-account.json jest w .gitignore).
 */

import { readFileSync } from 'node:fs';
import admin from 'firebase-admin';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://oscjielqlfgdhfugspzm.supabase.co';
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const SERVICE_ACCOUNT_PATH = process.env.FIREBASE_SERVICE_ACCOUNT;
const DRY_RUN = process.argv.includes('--dry-run');
const BUCKET = 'item-images';

if (!SUPABASE_SECRET_KEY || !SERVICE_ACCOUNT_PATH) {
    console.error('Brak SUPABASE_SECRET_KEY lub FIREBASE_SERVICE_ACCOUNT. Instrukcja na górze pliku.');
    process.exit(1);
}

admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8')))
});
const fdb = admin.firestore();
const sb = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
});

const COLLECTIONS = [
    { name: 'setsCollection', type: 'set', numberField: 'setNumber' },
    { name: 'minifigsCollection', type: 'minifigure', numberField: 'figureNumber' }
];

const COLUMNS = {
    name: 'name', theme: 'theme', year: 'year', status: 'status',
    pieceCount: 'piece_count', pricePaid: 'price_paid', marketValue: 'market_value',
    condition: 'condition', location: 'location', notes: 'notes'
};
const INT = new Set(['year', 'pieceCount']);
const NUM = new Set(['pricePaid', 'marketValue']);
const SKIP = new Set(['id', 'type', 'setNumber', 'figureNumber', 'imageUrl', 'dateAdded', 'lastModified']);
const STATUSES = new Set(['owned', 'wishlist', 'sold']);

function toDateString(v) {
    if (!v) return null;
    if (typeof v.toDate === 'function') return v.toDate().toISOString().slice(0, 10);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    const s = String(v);
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function plain(v) {
    // Timestampy Firestore w polach dodatkowych -> ISO
    if (v && typeof v.toDate === 'function') return v.toDate().toISOString();
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === 'object') {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
    }
    return v;
}

function mapDoc(doc, col, userId) {
    const d = doc.data();
    const row = {
        user_id: userId,
        type: col.type,
        legacy_id: doc.id,
        number: d[col.numberField] ? String(d[col.numberField]).trim() : null,
        name: d.name || '(bez nazwy)',
        date_added: toDateString(d.dateAdded) || toDateString(d.lastModified) || new Date().toISOString().slice(0, 10)
    };
    const extra = {};
    for (const [k, v] of Object.entries(d)) {
        if (COLUMNS[k]) {
            let val = v;
            if (INT.has(k)) { val = parseInt(v, 10); if (!Number.isFinite(val)) val = null; }
            else if (NUM.has(k)) { val = parseFloat(v); if (!Number.isFinite(val)) val = null; }
            else if (k === 'status') { val = STATUSES.has(v) ? v : null; }
            else if (val === '') { val = null; }
            row[COLUMNS[k]] = val;
        } else if (!SKIP.has(k) && v !== undefined) {
            extra[k] = plain(v);
        }
    }
    if (d.status && !STATUSES.has(d.status)) extra.legacyStatus = d.status;
    row.extra = extra;
    return { row, imageUrl: d.imageUrl || null };
}

async function findOrCreateUser(fbUser, existingByEmail) {
    const email = (fbUser.email || '').toLowerCase();
    if (existingByEmail.has(email)) return { id: existingByEmail.get(email), created: false };
    if (DRY_RUN) return { id: null, created: true };
    const { data, error } = await sb.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { firebase_uid: fbUser.uid }
    });
    if (error) throw new Error(`createUser ${email}: ${error.message}`);
    existingByEmail.set(email, data.user.id);
    return { id: data.user.id, created: true };
}

async function listSupabaseUsers() {
    const map = new Map();
    for (let page = 1; ; page++) {
        const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        for (const u of data.users) if (u.email) map.set(u.email.toLowerCase(), u.id);
        if (data.users.length < 1000) break;
    }
    return map;
}

async function listFirebaseUsers() {
    const users = [];
    let token;
    do {
        const res = await admin.auth().listUsers(1000, token);
        users.push(...res.users);
        token = res.pageToken;
    } while (token);
    return users;
}

async function uploadDataUrl(userId, itemId, dataUrl) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
    if (!m) return null;
    const mime = m[1] || 'image/jpeg';
    const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
    const contentType = ['image/webp', 'image/png', 'image/jpeg'].includes(mime) ? mime : 'image/jpeg';
    const path = `${userId}/${itemId}-legacy.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType, upsert: true });
    if (error) throw new Error(`upload ${path}: ${error.message}`);
    return path;
}

async function main() {
    console.log(DRY_RUN ? '== PRÓBA (nic nie zapisuję) ==' : '== MIGRACJA ==');
    const fbUsers = await listFirebaseUsers();
    const sbUsers = await listSupabaseUsers();
    console.log(`Użytkownicy Firebase: ${fbUsers.length}, już w Supabase: ${sbUsers.size}`);

    const totals = { users: 0, created: 0, items: 0, skipped: 0, images: 0, errors: 0 };

    for (const fbUser of fbUsers) {
        if (!fbUser.email) continue;
        totals.users++;
        const { id: userId, created } = await findOrCreateUser(fbUser, sbUsers);
        if (created) totals.created++;

        let already = new Set();
        if (userId) {
            const { data, error } = await sb.from('items').select('legacy_id').eq('user_id', userId).not('legacy_id', 'is', null);
            if (error) throw error;
            already = new Set(data.map(r => r.legacy_id));
        }

        for (const col of COLLECTIONS) {
            const snap = await fdb.collection(`users/${fbUser.uid}/${col.name}`).get();
            let n = 0;
            for (const doc of snap.docs) {
                if (already.has(doc.id)) { totals.skipped++; continue; }
                n++;
                if (DRY_RUN) {
                    if (String(doc.get('imageUrl') || '').startsWith('data:')) totals.images++;
                    totals.items++;
                    continue;
                }
                try {
                    const { row, imageUrl } = mapDoc(doc, col, userId);
                    row.id = crypto.randomUUID();
                    if (imageUrl && String(imageUrl).startsWith('data:')) {
                        row.image_path = await uploadDataUrl(userId, row.id, imageUrl);
                        totals.images++;
                    } else if (imageUrl) {
                        row.image_url = imageUrl;
                    }
                    const { error } = await sb.from('items').insert(row);
                    if (error) throw error;
                    totals.items++;
                } catch (e) {
                    totals.errors++;
                    console.error(`  ! ${fbUser.email} ${col.name}/${doc.id}: ${e.message}`);
                }
            }
            console.log(`  ${fbUser.email}: ${col.name} ${snap.size} w Firebase, do przeniesienia ${n}`);
        }
    }

    console.log('\nPodsumowanie:', totals);
    if (!DRY_RUN && totals.created > 0) {
        console.log('\nNowe konta nie mają hasła. Każdy użytkownik ustawia je przez "Nie pamiętasz hasła?" na stronie logowania.');
    }
}

main().then(() => process.exit(0)).catch((e) => {
    console.error('Migracja przerwana:', e);
    process.exit(1);
});
