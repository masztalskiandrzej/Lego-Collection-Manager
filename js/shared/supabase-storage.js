/**
 * Supabase Storage Adapter
 *
 * Zastępuje adapter Firestore. Interfejs (getCollection, addItem, updateItem,
 * deleteItem, getItem, getThemes, getStats, ...) i kształt obiektów zostają
 * takie same, więc kod setów i minifigurek się nie zmienia.
 *
 * Dane: tabela public.items (sety i minifigurki, kolumna type).
 * Zdjęcia: prywatny bucket "item-images", ścieżka {userId}/{itemId}-{czas}.{ext}.
 * Do wyświetlania aplikacja dostaje podpisane linki (ważne 7 dni).
 *
 * Pola przedmiotu, których nie ma w tabeli, trafiają do kolumny extra (jsonb),
 * więc nic z dawnych danych nie ginie.
 */

const ITEM_IMAGES_BUCKET = 'item-images';
const SIGNED_URL_TTL = 60 * 60 * 24 * 7; // 7 dni

// camelCase (aplikacja) -> kolumna w bazie
const ITEM_COLUMNS = {
    name: 'name',
    theme: 'theme',
    year: 'year',
    status: 'status',
    pieceCount: 'piece_count',
    pricePaid: 'price_paid',
    marketValue: 'market_value',
    condition: 'condition',
    location: 'location',
    notes: 'notes',
    dateAdded: 'date_added'
};

const INT_FIELDS = new Set(['year', 'pieceCount']);
const NUM_FIELDS = new Set(['pricePaid', 'marketValue']);

// Pola, które nie trafiają do extra
const RESERVED_FIELDS = new Set([
    'id', 'type', 'setNumber', 'figureNumber', 'imageUrl', 'imagePath',
    'lastModified', 'userId', 'user_id', 'extra'
]);

function createSupabaseStorage(collectionType, getUserId) {
    const itemType = collectionType === 'minifigsCollection' ? 'minifigure' : 'set';
    const numberField = itemType === 'minifigure' ? 'figureNumber' : 'setNumber';

    return {
        collectionType,
        getUserId,

        _sb() {
            const sb = window.getSupabase && window.getSupabase();
            if (!sb) throw new Error('Supabase not initialized');
            return sb;
        },

        _requireUser() {
            const userId = this.getUserId();
            if (!userId) throw new Error('User not authenticated');
            return userId;
        },

        _cleanValue(field, value) {
            if (value === undefined) return undefined;
            if (value === '' && (INT_FIELDS.has(field) || NUM_FIELDS.has(field))) return null;
            if (INT_FIELDS.has(field)) {
                const n = parseInt(value, 10);
                return Number.isFinite(n) ? n : null;
            }
            if (NUM_FIELDS.has(field)) {
                if (value === null) return null;
                const n = parseFloat(value);
                return Number.isFinite(n) ? n : null;
            }
            if (field === 'dateAdded') {
                if (!value) return undefined;
                return String(value).slice(0, 10);
            }
            if (field === 'status' && !value) return null;
            return value;
        },

        /**
         * Obiekt aplikacji -> wiersz bazy (bez zdjęcia; zdjęcie obsługuje _resolveImage)
         */
        _toRow(item, existingExtra) {
            const row = {};
            const extra = Object.assign({}, existingExtra || {});
            let extraChanged = false;

            for (const [key, value] of Object.entries(item)) {
                if (ITEM_COLUMNS[key]) {
                    const v = this._cleanValue(key, value);
                    if (v !== undefined) row[ITEM_COLUMNS[key]] = v;
                } else if (key === numberField) {
                    row.number = value ? String(value).trim() : null;
                } else if (!RESERVED_FIELDS.has(key) && value !== undefined) {
                    extra[key] = value;
                    extraChanged = true;
                }
            }
            if (extraChanged || existingExtra === undefined) row.extra = extra;
            return row;
        },

        /**
         * Wiersz bazy -> obiekt aplikacji
         */
        _fromRow(row, signedUrl) {
            const item = Object.assign({}, row.extra || {});
            item.id = row.id;
            item.type = row.type;
            item[numberField] = row.number || '';
            item.name = row.name;
            item.theme = row.theme || '';
            item.year = row.year;
            item.status = row.status;
            if (row.type === 'set') item.pieceCount = row.piece_count;
            item.pricePaid = row.price_paid !== null ? Number(row.price_paid) : 0;
            item.marketValue = row.market_value !== null ? Number(row.market_value) : null;
            item.condition = row.condition || '';
            item.location = row.location || '';
            item.notes = row.notes || '';
            item.imageUrl = signedUrl || row.image_url || null;
            item.imagePath = row.image_path || null;
            item.dateAdded = row.date_added;
            item.lastModified = row.updated_at ? String(row.updated_at).slice(0, 10) : null;
            return item;
        },

        _isOwnSignedUrl(url) {
            return typeof url === 'string' &&
                url.indexOf('/storage/v1/object/sign/' + ITEM_IMAGES_BUCKET + '/') !== -1;
        },

        async _uploadDataUrl(userId, itemId, dataUrl) {
            const blob = await (await fetch(dataUrl)).blob();
            const mime = blob.type || 'image/jpeg';
            const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
            const path = `${userId}/${itemId}-${Date.now()}.${ext}`;
            const { error } = await this._sb().storage
                .from(ITEM_IMAGES_BUCKET)
                .upload(path, blob, { contentType: mime, upsert: false });
            if (error) {
                if (/size|large|exceed/i.test(error.message || '')) {
                    throw new Error('Zdjęcie jest zbyt duże! Proszę wybrać mniejsze zdjęcie (maks. 2 MB).');
                }
                throw error;
            }
            return path;
        },

        async _removeFile(path) {
            if (!path) return;
            try {
                await this._sb().storage.from(ITEM_IMAGES_BUCKET).remove([path]);
            } catch (e) { /* plik osierocony nie blokuje zapisu */ }
        },

        /**
         * Ustala kolumny zdjęcia na podstawie imageUrl z formularza.
         * Zwraca { columns, oldPathToRemove } albo null, gdy zdjęcie bez zmian.
         */
        async _resolveImage(userId, itemId, imageUrl, currentPath) {
            if (imageUrl === undefined) return null;
            // Formularz odsyła podpisany link do istniejącego pliku -> bez zmian
            if (this._isOwnSignedUrl(imageUrl)) return null;

            if (!imageUrl) {
                return { columns: { image_path: null, image_url: null }, oldPathToRemove: currentPath };
            }
            if (String(imageUrl).startsWith('data:')) {
                const path = await this._uploadDataUrl(userId, itemId, imageUrl);
                return { columns: { image_path: path, image_url: null }, oldPathToRemove: currentPath };
            }
            // Zewnętrzny link (Rebrickable, LEGO.com, ...)
            return { columns: { image_path: null, image_url: imageUrl }, oldPathToRemove: currentPath };
        },

        async _signUrls(rows) {
            const paths = rows.map(r => r.image_path).filter(Boolean);
            const map = {};
            if (paths.length === 0) return map;
            const { data, error } = await this._sb().storage
                .from(ITEM_IMAGES_BUCKET)
                .createSignedUrls(paths, SIGNED_URL_TTL);
            if (error || !data) return map;
            for (const entry of data) {
                if (entry && entry.path && entry.signedUrl) map[entry.path] = entry.signedUrl;
            }
            return map;
        },

        /**
         * Wszystkie przedmioty tego typu, najnowsze pierwsze.
         * Błąd sieci/bazy jest rzucany dalej (nie udajemy pustej kolekcji).
         */
        async getCollection() {
            const userId = this.getUserId();
            if (!userId) return [];

            // Jedno odświeżenie widoku woła getCollection kilka razy (motywy,
            // statystyki, lista) - przez chwilę używamy tego samego wyniku.
            const now = Date.now();
            if (this._cache && this._cache.userId === userId && now - this._cache.at < 2000) {
                return this._cache.promise;
            }
            const promise = this._loadCollection();
            this._cache = { userId, at: now, promise };
            promise.catch(() => { this._cache = null; });
            return promise;
        },

        _invalidate() {
            this._cache = null;
        },

        async _loadCollection() {
            const { data, error } = await this._sb()
                .from('items')
                .select('*')
                .eq('type', itemType)
                .order('date_added', { ascending: false })
                .order('updated_at', { ascending: false });
            if (error) throw error;

            const signed = await this._signUrls(data);
            return data.map(row => this._fromRow(row, signed[row.image_path]));
        },

        async saveCollection(items) {
            // Zapis pojedynczo (addItem/updateItem), jak wcześniej
        },

        async addItem(item) {
            this._invalidate();
            const userId = this._requireUser();
            const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : undefined;

            const row = this._toRow(item);
            row.type = itemType;
            row.user_id = userId;
            if (id) row.id = id;
            if (!row.date_added) row.date_added = new Date().toISOString().slice(0, 10);

            const image = await this._resolveImage(userId, id || 'new', item.imageUrl, null);
            if (image) Object.assign(row, image.columns);

            const { data, error } = await this._sb().from('items').insert(row).select('id').single();
            if (error) {
                if (image && image.columns.image_path) await this._removeFile(image.columns.image_path);
                throw error;
            }
            return data.id;
        },

        async updateItem(id, updates) {
            this._invalidate();
            const userId = this._requireUser();

            const { data: current, error: readError } = await this._sb()
                .from('items')
                .select('extra, image_path')
                .eq('id', id)
                .single();
            if (readError) throw readError;

            const row = this._toRow(updates, current.extra || {});
            const image = await this._resolveImage(userId, id, updates.imageUrl, current.image_path);
            if (image) Object.assign(row, image.columns);

            if (Object.keys(row).length > 0) {
                const { error } = await this._sb().from('items').update(row).eq('id', id);
                if (error) {
                    if (image && image.columns.image_path) await this._removeFile(image.columns.image_path);
                    throw error;
                }
            }
            if (image && image.oldPathToRemove && image.oldPathToRemove !== image.columns.image_path) {
                await this._removeFile(image.oldPathToRemove);
            }
        },

        async deleteItem(id) {
            this._invalidate();
            this._requireUser();
            const { data, error } = await this._sb()
                .from('items')
                .delete()
                .eq('id', id)
                .select('image_path');
            if (error) throw error;
            const path = data && data[0] && data[0].image_path;
            if (path) await this._removeFile(path);
        },

        async getItem(id) {
            if (!this.getUserId()) return null;
            const { data, error } = await this._sb()
                .from('items')
                .select('*')
                .eq('id', id)
                .maybeSingle();
            if (error || !data) return null;
            const signed = await this._signUrls([data]);
            return this._fromRow(data, signed[data.image_path]);
        },

        generateId() {
            return (window.crypto && crypto.randomUUID)
                ? crypto.randomUUID()
                : Date.now().toString(36) + Math.random().toString(36).substr(2);
        },

        async isEmpty() {
            const userId = this.getUserId();
            if (!userId) return true;
            const { count, error } = await this._sb()
                .from('items')
                .select('id', { count: 'exact', head: true })
                .eq('type', itemType);
            if (error) throw error;
            return count === 0;
        },

        /**
         * Usuń całą kolekcję tego typu (OSTROŻNIE)
         */
        async clearCollection() {
            this._invalidate();
            this._requireUser();
            const { data, error } = await this._sb()
                .from('items')
                .delete()
                .eq('type', itemType)
                .select('image_path');
            if (error) throw error;
            const paths = (data || []).map(r => r.image_path).filter(Boolean);
            if (paths.length) {
                try { await this._sb().storage.from(ITEM_IMAGES_BUCKET).remove(paths); } catch (e) { /* ignore */ }
            }
        },

        async getThemes() {
            const items = await this.getCollection();
            const themes = [...new Set(items.map(item => item.theme).filter(Boolean))];
            return themes.sort();
        },

        async getStats() {
            const items = await this.getCollection();
            // Suma w walucie bieżącego języka (przedmioty mogą mieć różne waluty)
            if (window.Currency) await window.Currency.ready(items);
            const money = (item) => window.Currency ? window.Currency.amount(item, 'pricePaid') : (parseFloat(item.pricePaid) || 0);
            const stats = {
                total: items.length,
                owned: items.filter(item => item.status === 'owned').length,
                wishlist: items.filter(item => item.status === 'wishlist').length,
                sold: items.filter(item => item.status === 'sold').length,
                totalValue: items.reduce((sum, item) => sum + money(item), 0),
                totalPieces: items.reduce((sum, item) => sum + (parseInt(item.pieceCount, 10) || 0), 0)
            };
            if (itemType === 'set') {
                stats.sets = items.length;
                stats.minifigs = 0;
            } else {
                stats.minifigs = items.length;
            }
            return stats;
        },

        async loadSampleData(sampleData) {
            for (const item of sampleData) {
                await this.addItem(item);
            }
        }
    };
}

window.createSupabaseStorage = createSupabaseStorage;
