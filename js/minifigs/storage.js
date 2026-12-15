/**
 * Storage Module - Supabase for Minifigures Collection Manager
 *
 * ALL data is stored in Supabase (Postgres + Storage)
 * Each user has their own collection tied to their account
 * REQUIRES authentication - localStorage fallback removed
 */

const Storage = {
    dataStore: null,
    _initialized: false,

    /**
     * Initialize Supabase storage
     * REQUIRES user to be authenticated
     */
    async initBackend() {
        if (this._initialized) return;

        if (typeof window.Auth === 'undefined') {
            throw new Error('Auth module not available. Please ensure you are logged in.');
        }

        // Wait for initial auth state to be determined
        if (!window.Auth.initialAuthStateDetermined) {
            const isLoggedIn = await window.Auth.waitForAuthState();
        }

        if (!window.Auth.isAuthenticated()) {
            throw new Error('Authentication required. Please log in to access your collection.');
        }

        if (typeof window.createSupabaseStorage === 'undefined') {
            throw new Error('Supabase storage module not available.');
        }

        this.dataStore = window.createSupabaseStorage(
            'minifigsCollection',
            () => window.Auth.getUserId()
        );
        this._initialized = true;
    },

    /**
     * Make sure the Supabase adapter is ready
     */
    async _ensureBackend() {
        await this.initBackend();
        return this.dataStore !== null;
    },

    /**
     * Generate a unique ID for items
     */
    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    },

    /**
     * Get the entire collection
     * @returns {Promise<Array>} Array of collection items
     */
    async getCollection() {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to access your collection.');
        }
        const result = await this.dataStore.getCollection();
        if (result.length > 0) {
        }
        return result;
    },

    /**
     * Save the entire collection (not used - items are saved one by one)
     */
    saveCollection(collection) {
        // Items are saved individually, not as batch
        return Promise.resolve(true);
    },

    /**
     * Add a new item to the collection
     * @param {Object} item - Item to add
     * @returns {Promise<Object>} The added item with generated ID
     */
    async addItem(item) {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to add items.');
        }
        const id = await this.dataStore.addItem({
            ...item,
            type: 'minifigure'
        });
        return { ...item, id, type: 'minifigure' };
    },

    /**
     * Update an existing item in the collection
     * @param {string} id - Item ID to update
     * @param {Object} updates - Object with updated properties
     * @returns {Promise<Object>} The updated item
     */
    async updateItem(id, updates) {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to update items.');
        }
        await this.dataStore.updateItem(id, updates);
        return { ...updates, id };
    },

    /**
     * Delete an item from the collection
     * @param {string} id - Item ID to delete
     * @returns {Promise<boolean>} True if deleted
     */
    async deleteItem(id) {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to delete items.');
        }
        await this.dataStore.deleteItem(id);
        return true;
    },

    /**
     * Get a single item by ID
     * @param {string} id - Item ID
     * @returns {Promise<Object>} The item
     */
    async getItem(id) {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to access your collection.');
        }
        return await this.dataStore.getItem(id);
    },

    /**
     * Check if collection is empty
     * @returns {Promise<boolean>}
     */
    async isEmpty() {
        if (!await this._ensureBackend()) {
            return true;
        }
        return await this.dataStore.isEmpty();
    },

    /**
     * Clear all collection data
     */
    async clearCollection() {
        if (!await this._ensureBackend()) {
            throw new Error('Authentication required. Please log in to access your collection.');
        }
        await this.dataStore.clearCollection();
    },

    /**
     * Load sample data into collection (disabled - no sample data)
     * @returns {Promise<boolean>}
     */
    async loadSampleData(sampleData) {
        if (!await this._ensureBackend()) {
            return false;
        }
        // Sample data is now empty - this function exists for compatibility
        if (sampleData && sampleData.length > 0) {
            const minifigsData = sampleData.map(item => ({ ...item, type: 'minifigure' }));
            await this.dataStore.loadSampleData(minifigsData);
        }
        return true;
    },

    /**
     * Get all unique themes from collection
     * @returns {Promise<Array>} Array of unique theme names
     */
    async getThemes() {
        if (!await this._ensureBackend()) {
            return [];
        }
        return await this.dataStore.getThemes();
    },

    /**
     * Get collection statistics
     * @returns {Promise<Object>} Stats object with counts and total value
     */
    async getStats() {
        if (!await this._ensureBackend()) {
            return {
                total: 0,
                owned: 0,
                wishlist: 0,
                sold: 0,
                totalValue: 0
            };
        }
        return await this.dataStore.getStats();
    },

    /**
     * Check if a figure number already exists in the collection
     * @param {string} figureNumber - The figure number to check
     * @param {string} excludeId - Optional ID to exclude (for edits)
     * @returns {Promise<Object|null>} The existing item if found, null otherwise
     */
    async checkDuplicateByFigureNumber(figureNumber, excludeId = null) {
        if (!await this._ensureBackend()) {
            return null;
        }

        const collection = await this.getCollection();
        const duplicate = collection.find(item =>
            item.figureNumber && item.figureNumber.toString() === figureNumber.toString() && item.id !== excludeId
        );

        if (duplicate) {
        } else {
        }

        return duplicate || null;
    }
};

// Export globally
window.Storage = Storage;
