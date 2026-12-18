/**
 * Social Sharing Module - Collection Cards, QR Codes & Social Features
 * Generates shareable visuals and QR codes for collections
 *
 * @version 1.0.0
 * @author Claude Code
 */

const SocialSharing = {
    // External libraries (loaded on demand)
    qrCodeLibrary: null,
    html2CanvasLibrary: null,

    /**
     * Initialize social sharing module
     */
    init() {
        this.isInitialized = true;
    },

    /**
     * Generate a beautiful collection card image
     * @param {Object} collectionData - Collection statistics
     * @param {string} username - User's name
     * @param {string} collectionType - 'sets' or 'minifigs'
     * @returns {Promise<string>} - Data URL of generated image
     */
    async generateCollectionCard(collectionData, username = 'Brick Collector', collectionType = 'sets') {
        try {

            // Create card HTML template
            const cardHTML = this.createCardHTML(collectionData, username, collectionType);

            // Create temporary container
            const container = document.createElement('div');
            container.innerHTML = cardHTML;
            container.style.position = 'absolute';
            container.style.left = '-9999px';
            container.style.top = '0';
            document.body.appendChild(container);

            const cardElement = container.firstElementChild;

            // Load html2canvas library dynamically
            await this.loadHtml2Canvas();

            // Generate image
            const canvas = await this.html2CanvasLibrary(cardElement, {
                backgroundColor: collectionType === 'sets' ? '#FFE5E5' : '#E5F5FF',
                scale: 2, // High resolution
                logging: false,
                useCORS: true,
                allowTaint: true
            });

            // Convert to data URL
            const imageDataUrl = canvas.toDataURL('image/png');

            // Cleanup
            document.body.removeChild(container);

            return imageDataUrl;

        } catch (error) {
            throw new Error(t('share.cardErr') + error.message);
        }
    },

    /**
     * Generate QR code for collection URL
     * @param {string} url - URL to encode
     * @param {Object} options - QR code options
     * @returns {Promise<string>} - Data URL of QR code image
     */
    async generateQRCode(url, options = {}) {
        try {
            const size = options.width || 600;
            const margin = options.margin !== undefined ? options.margin : 4; // w modułach

            await this.loadQRCodeLibrary();

            const qr = this.qrCodeLibrary(0, 'M');
            qr.addData(url);
            qr.make();

            const count = qr.getModuleCount();
            const cell = Math.max(1, Math.floor(size / (count + margin * 2)));
            const dim = cell * (count + margin * 2);

            const canvas = document.createElement('canvas');
            canvas.width = dim;
            canvas.height = dim;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, dim, dim);
            ctx.fillStyle = '#000000';
            for (let r = 0; r < count; r++) {
                for (let c = 0; c < count; c++) {
                    if (qr.isDark(r, c)) {
                        ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
                    }
                }
            }
            return canvas.toDataURL('image/png');

        } catch (error) {
            throw new Error(t('share.qrErr') + error.message);
        }
    },

    /**
     * Create HTML template for collection card
     * @param {Object} data - Collection data
     * @param {string} username - User name
     * @param {string} collectionType - Collection type
     * @returns {string} - HTML string
     */
    createCardHTML(data, username, collectionType) {
        const themeColors = collectionType === 'sets'
            ? { primary: '#E3000B', secondary: '#FFD500', background: '#FFE5E5' }
            : { primary: '#006DB7', secondary: '#FFD500', background: '#E5F5FF' };

        const icon = collectionType === 'sets' ? '🧱' : '👤';

        return `
            <div class="collection-card" style="
                width: 600px;
                height: 400px;
                background: linear-gradient(135deg, ${themeColors.background} 0%, ${themeColors.secondary}40 100%);
                border-radius: 20px;
                padding: 40px;
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                box-sizing: border-box;
                position: relative;
                overflow: hidden;
                box-shadow: 0 10px 40px rgba(0,0,0,0.1);
            ">
                <!-- Decorative elements -->
                <div style="
                    position: absolute;
                    top: -50px;
                    right: -50px;
                    width: 200px;
                    height: 200px;
                    background: ${themeColors.primary}20;
                    border-radius: 50%;
                "></div>
                <div style="
                    position: absolute;
                    bottom: -30px;
                    left: -30px;
                    width: 150px;
                    height: 150px;
                    background: ${themeColors.secondary}40;
                    border-radius: 50%;
                "></div>

                <!-- Header -->
                <div style="
                    display: flex;
                    align-items: center;
                    gap: 15px;
                    margin-bottom: 30px;
                    position: relative;
                    z-index: 1;
                ">
                    <div style="
                        font-size: 48px;
                        filter: drop-shadow(0 4px 8px rgba(0,0,0,0.2));
                    ">${icon}</div>
                    <div>
                        <div style="
                            font-size: 14px;
                            color: #666;
                            font-weight: 500;
                        ">${t('share.myCollection')}</div>
                        <div style="
                            font-size: 28px;
                            font-weight: 700;
                            color: ${themeColors.primary};
                        ">${String(username == null ? '' : username).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}</div>
                    </div>
                </div>

                <!-- Stats Grid -->
                <div style="
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 20px;
                    margin-bottom: 30px;
                    position: relative;
                    z-index: 1;
                ">
                    <div style="
                        background: white;
                        padding: 20px;
                        border-radius: 15px;
                        text-align: center;
                        box-shadow: 0 4px 15px rgba(0,0,0,0.08);
                    ">
                        <div style="
                            font-size: 36px;
                            font-weight: 700;
                            color: ${themeColors.primary};
                            margin-bottom: 5px;
                        ">${data.totalItems || 0}</div>
                        <div style="
                            font-size: 12px;
                            color: #666;
                            text-transform: uppercase;
                            letter-spacing: 1px;
                        ">${t('share.totalItems')}</div>
                    </div>

                    <div style="
                        background: white;
                        padding: 20px;
                        border-radius: 15px;
                        text-align: center;
                        box-shadow: 0 4px 15px rgba(0,0,0,0.08);
                    ">
                        <div style="
                            font-size: 36px;
                            font-weight: 700;
                            color: ${themeColors.secondary};
                            margin-bottom: 5px;
                        ">${data.themes?.length || 0}</div>
                        <div style="
                            font-size: 12px;
                            color: #666;
                            text-transform: uppercase;
                            letter-spacing: 1px;
                        ">${t('share.themes')}</div>
                    </div>

                    <div style="
                        background: white;
                        padding: 20px;
                        border-radius: 15px;
                        text-align: center;
                        box-shadow: 0 4px 15px rgba(0,0,0,0.08);
                    ">
                        <div style="
                            font-size: 36px;
                            font-weight: 700;
                            color: #4CAF50;
                            margin-bottom: 5px;
                        ">${(window.Currency ? window.Currency.format((data.totalValue || 0), { decimals: 0 }) : '$' + Math.round((data.totalValue || 0)))}</div>
                        <div style="
                            font-size: 12px;
                            color: #666;
                            text-transform: uppercase;
                            letter-spacing: 1px;
                        ">${t('share.totalValue')}</div>
                    </div>
                </div>

                <!-- Featured Themes -->
                <div style="
                    background: white;
                    padding: 20px;
                    border-radius: 15px;
                    box-shadow: 0 4px 15px rgba(0,0,0,0.08);
                    position: relative;
                    z-index: 1;
                ">
                    <div style="
                        font-size: 14px;
                        color: #666;
                        margin-bottom: 10px;
                        font-weight: 600;
                    ">${t('share.topThemes')}</div>
                    <div style="
                        display: flex;
                        gap: 10px;
                        flex-wrap: wrap;
                    ">
                        ${(data.themes || []).slice(0, 5).map(theme => `
                            <span style="
                                background: ${themeColors.primary}15;
                                color: ${themeColors.primary};
                                padding: 8px 16px;
                                border-radius: 20px;
                                font-size: 12px;
                                font-weight: 600;
                            ">${theme}</span>
                        `).join('')}
                    </div>
                </div>

                <!-- Footer -->
                <div style="
                    position: absolute;
                    bottom: 20px;
                    right: 30px;
                    font-size: 10px;
                    color: #999;
                ">
                    ${t('share.generatedWith')}
                </div>
            </div>
        `;
    },

    /**
     * Load html2canvas library dynamically
     */
    async loadHtml2Canvas() {
        if (this.html2CanvasLibrary) {
            return; // Already loaded
        }

        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'js/vendor/html2canvas/html2canvas.min.js?v=1.4.1';

            script.onload = () => {
                this.html2CanvasLibrary = window.html2canvas;
                resolve();
            };

            script.onerror = () => {
                reject(new Error(t('share.html2canvasErr')));
            };

            document.head.appendChild(script);
        });
    },

    /**
     * Load QR Code library dynamically
     */
    async loadQRCodeLibrary() {
        if (this.qrCodeLibrary) {
            return; // Already loaded
        }
        if (typeof window.qrcode === 'function') {
            this.qrCodeLibrary = window.qrcode;
            return;
        }

        // Biblioteka leży w repo (js/vendor), bez zależności od zewnętrznego CDN
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'js/vendor/qrcode-generator.js';

            script.onload = () => {
                this.qrCodeLibrary = window.qrcode;
                this.qrCodeLibrary ? resolve() : reject(new Error(t('share.qrLibErr')));
            };

            script.onerror = () => {
                reject(new Error(t('share.qrLibErr')));
            };

            document.head.appendChild(script);
        });
    },

    /**
     * Share collection on social media
     * @param {string} platform - Social platform (twitter, facebook, etc.)
     * @param {string} text - Share text
     * @param {string} url - URL to share
     * @param {string} imageUrl - Optional image URL
     */
    shareOnSocialMedia(platform, text, url, imageUrl = null) {
        const encodedText = encodeURIComponent(text);
        const encodedUrl = encodeURIComponent(url);
        const encodedImage = imageUrl ? encodeURIComponent(imageUrl) : '';

        const shareUrls = {
            twitter: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
            facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
            linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
            pinterest: `https://pinterest.com/pin/create/button/?url=${encodedUrl}&media=${encodedImage}&description=${encodedText}`,
            reddit: `https://reddit.com/submit?url=${encodedUrl}&title=${encodedText}`,
            whatsapp: `https://wa.me/?text=${encodedText}%20${encodedUrl}`
        };

        const shareUrl = shareUrls[platform.toLowerCase()];

        if (shareUrl) {
            window.open(shareUrl, '_blank', 'width=600,height=400');
        } else {
            throw new Error(t('share.unsupportedPlatform', { p: platform }));
        }
    },

    /**
     * Download generated image
     * @param {string} dataUrl - Image data URL
     * @param {string} filename - File name
     */
    downloadImage(dataUrl, filename = 'collection-card.png') {
        try {
            const link = document.createElement('a');
            link.href = dataUrl;
            link.download = filename;
            link.style.display = 'none';

            document.body.appendChild(link);
            link.click();

            document.body.removeChild(link);

        } catch (error) {
            throw error;
        }
    },

    /**
     * Generate share text for social media
     * @param {Object} data - Collection data
     * @param {string} collectionType - Collection type
     * @returns {string} - Share text
     */
    generateShareText(data, collectionType = 'sets') {
        const typeLabel = t(collectionType === 'sets' ? 'share.legoSets' : 'share.legoMinifigs');

        return t('share.textBody', {
            type: typeLabel,
            items: data.totalItems,
            value: (window.Currency ? window.Currency.format((data.totalValue || 0), { decimals: 0 }) : '$' + Math.round((data.totalValue || 0))),
            themes: data.themes?.length || 0
        });
    },

    /**
     * Okno „Udostępnij kolekcję”: publiczny link (kopiuj / otwórz) i opcjonalnie kod QR.
     * Używane przez przyciski „Wygeneruj publiczny link” i „Wygeneruj kod QR”.
     * @param {string} collectionType - 'sets' or 'minifigs'
     * @param {{qr?: boolean}} opts
     */
    async showShareDialog(collectionType = 'sets', opts = {}) {
        if (!window.Auth || !window.Auth.getUserId()) {
            Dialogs.alert(t('msg.loginRequiredPublic'), { type: 'warning' });
            return;
        }

        let link, qrDataUrl = null;
        try {
            link = await window.ExportImport.generatePublicLink(collectionType);
            if (opts.qr) qrDataUrl = await this.generateQRCode(link);
        } catch (error) {
            const prefix = opts.qr ? t('msg.qrErr') : t('msg.publicLinkErr');
            Dialogs.alert(prefix + (error && error.message ? error.message : error), { type: 'error' });
            return;
        }

        if (!document.getElementById('share-dlg-style')) {
            const st = document.createElement('style');
            st.id = 'share-dlg-style';
            st.textContent = [
                '.share-qr{display:block;width:220px;height:220px;margin:0 auto 14px;border-radius:8px;image-rendering:pixelated}',
                '.share-link{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d5dae1;border-radius:10px;',
                'font-size:.85rem;font-family:inherit;background:#f6f8fa;color:#222;margin:0 0 8px}',
                '[data-theme="dark"] .share-link{background:#141922;border-color:#2f3747;color:#e8eaf0}',
                '.share-note{font-size:.8rem;color:#666;margin:0 0 16px;line-height:1.45}',
                '[data-theme="dark"] .share-note{color:#9aa3b2}',
                '.dlg-btn.share-off{color:#d32f2f}',
                '[data-theme="dark"] .dlg-btn.share-off{color:#ff6b6b}'
            ].join('');
            document.head.appendChild(st);
        }

        // Klasy .dlg-* pochodzą z js/shared/dialogs.js
        if (window.Dialogs && Dialogs.injectStyle) Dialogs.injectStyle();

        const overlay = document.createElement('div');
        overlay.className = 'dlg-overlay';
        overlay.innerHTML =
            '<div class="dlg-card" role="dialog" aria-modal="true">' +
            '<div class="dlg-title"><span class="dlg-title-icon">' + (opts.qr ? '📱' : '🔗') + '</span>' +
            '<span class="dlg-title-text"></span></div>' +
            (qrDataUrl ? '<img class="share-qr" alt="QR">' : '') +
            '<input class="share-link" type="text" readonly>' +
            '<p class="share-note"></p>' +
            '<div class="dlg-actions"></div></div>';
        overlay.querySelector('.dlg-title-text').textContent = t('share.dlgTitle');
        if (qrDataUrl) overlay.querySelector('.share-qr').src = qrDataUrl;
        const input = overlay.querySelector('.share-link');
        input.value = link;
        input.addEventListener('focus', () => input.select());
        overlay.querySelector('.share-note').textContent = t('share.dlgNote');

        const actions = overlay.querySelector('.dlg-actions');
        const addBtn = (label, cls, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dlg-btn ' + cls;
            b.textContent = label;
            b.addEventListener('click', fn);
            actions.appendChild(b);
            return b;
        };

        const close = () => {
            overlay.classList.remove('dlg-open');
            document.removeEventListener('keydown', onKey);
            setTimeout(() => overlay.remove(), 200);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };

        addBtn(t('common.close'), 'dlg-btn-cancel', close);
        const offBtn = addBtn(t('share.disable'), 'dlg-btn-cancel share-off', async () => {
            const ok = await Dialogs.confirm(t('share.disableConfirm'), {
                danger: true, confirmLabel: t('share.disable')
            });
            if (!ok) return;
            offBtn.disabled = true;
            try {
                await window.ExportImport.disablePublicLink(collectionType);
                close();
                Dialogs.alert(t('share.disabled'), { type: 'success' });
            } catch (error) {
                offBtn.disabled = false;
                Dialogs.alert(t('share.disableErr') + (error && error.message ? error.message : error), { type: 'error' });
            }
        });
        if (qrDataUrl) {
            addBtn(t('share.downloadQr'), 'dlg-btn-cancel', () => {
                const a = document.createElement('a');
                a.href = qrDataUrl;
                a.download = collectionType === 'minifigs' ? 'kod-qr-figurki.png' : 'kod-qr-zestawy.png';
                document.body.appendChild(a);
                a.click();
                a.remove();
            });
        }
        const copyBtn = addBtn(t('share.copyLink'), 'dlg-btn-ok', async () => {
            try {
                await navigator.clipboard.writeText(link);
            } catch (e) {
                input.focus();
                input.select();
                try { document.execCommand('copy'); } catch (e2) { /* zostaje zaznaczony tekst */ }
            }
            copyBtn.textContent = t('share.copied');
        });

        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        document.addEventListener('keydown', onKey);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('dlg-open'));
    }
};

// Export module globally (for non-module loading)
window.SocialSharing = SocialSharing;
