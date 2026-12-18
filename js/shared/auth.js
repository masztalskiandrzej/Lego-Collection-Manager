/**
 * Authentication Module - Supabase Auth
 *
 * Works without ES modules (supabase-js UMD build, loaded in HTML).
 *
 * Obsługuje:
 * - Rejestrację z potwierdzeniem e-maila (link w mailu)
 * - Logowanie (wymaga potwierdzonego e-maila)
 * - Ponowne wysłanie linku potwierdzającego
 * - Reset hasła (link w mailu -> ustawienie nowego hasła)
 * - Wylogowanie
 * - Śledzenie stanu autentykacji
 *
 * Kształt użytkownika zostaje jak w wersji Firebase: { uid, email, emailVerified },
 * więc reszta aplikacji nie musi się zmieniać.
 */

const Auth = {
    currentUser: null,
    pendingCredentials: null,
    authStateCallback: null,
    passwordRecoveryCallback: null,
    isPasswordRecovery: false,
    initialAuthStateDetermined: false,
    initialAuthStatePromise: null,
    _sb: null,

    /**
     * Inicjalizacja modułu autentykacji
     */
    init() {
        if (this._sb) return;
        if (!window.initSupabase || !window.initSupabase()) {
            return;
        }

        this._sb = window.getSupabase();

        // Link resetu hasła ląduje z #...type=recovery w adresie
        if (/type=recovery/.test(window.location.hash)) {
            this.isPasswordRecovery = true;
        }

        this.initialAuthStatePromise = new Promise((resolve) => {
            this._sb.auth.onAuthStateChange((event, session) => {
                const user = this._wrapUser(session && session.user);
                const prevUid = this.currentUser ? this.currentUser.uid : null;
                const nextUid = user ? user.uid : null;
                this.currentUser = user;

                if (event === 'PASSWORD_RECOVERY') {
                    this.isPasswordRecovery = true;
                    if (this.passwordRecoveryCallback) {
                        setTimeout(() => this.passwordRecoveryCallback(), 0);
                    }
                }

                const isInitial = !this.initialAuthStateDetermined;
                if (isInitial) {
                    this.initialAuthStateDetermined = true;
                    resolve(user);
                }

                // Jak w Firebase: callback tylko przy zmianie zalogowanego użytkownika
                // (nie przy odświeżeniu tokena). setTimeout - Supabase zaleca nie wołać
                // swojego API synchronicznie wewnątrz tego callbacka.
                if ((isInitial || prevUid !== nextUid) && this.authStateCallback) {
                    setTimeout(() => this.authStateCallback(user), 0);
                }
            });
        });
    },

    _wrapUser(user) {
        if (!user) return null;
        return {
            uid: user.id,
            email: user.email,
            emailVerified: !!user.email_confirmed_at
        };
    },

    _redirectUrl() {
        // Po kliknięciu linku z maila wracamy na stronę logowania
        const base = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
        return base + 'login.html';
    },

    /**
     * Wymagania hasła (takie same jak w Supabase: Authentication -> Email):
     * min. 8 znaków, mała i wielka litera, cyfra i znak specjalny.
     * Zwraca listę kluczy niespełnionych zasad (pusta = hasło OK).
     */
    PASSWORD_MIN: 8,
    passwordProblems(password) {
        const p = String(password || '');
        const out = [];
        if (p.length < this.PASSWORD_MIN) out.push('length');
        if (!/[a-z]/.test(p)) out.push('lower');
        if (!/[A-Z]/.test(p)) out.push('upper');
        if (!/[0-9]/.test(p)) out.push('digit');
        if (!/[!@#$%^&*()_+\-=\[\]{};'\\:"|<>?,./`~]/.test(p)) out.push('symbol');
        return out;
    },

    /** Komunikat dla użytkownika o niespełnionych zasadach hasła albo null. */
    passwordMessage(password) {
        const bad = this.passwordProblems(password);
        if (!bad.length) return null;
        const tt = (k, f) => (window.I18N && window.I18N.t(k) !== k ? window.I18N.t(k) : f);
        const names = {
            length: tt('pw.length', 'co najmniej 8 znaków'),
            lower: tt('pw.lower', 'małą literę'),
            upper: tt('pw.upper', 'wielką literę'),
            digit: tt('pw.digit', 'cyfrę'),
            symbol: tt('pw.symbol', 'znak specjalny, np. ! ? # @')
        };
        return tt('pw.needs', 'Hasło musi mieć:') + ' ' + bad.map((k) => names[k]).join(', ') + '.';
    },

    /**
     * Zarejestruj nowego użytkownika
     * @param {string} email
     * @param {string} password - patrz passwordProblems()
     */
    async register(email, password) {
        const { data, error } = await this._sb.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: this._redirectUrl() }
        });
        if (error) throw this.handleAuthError(error);

        // Przy włączonym potwierdzaniu Supabase nie zdradza, czy e-mail już istnieje:
        // zwraca użytkownika bez tożsamości.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            throw new Error('Ten email jest już zarejestrowany.');
        }

        this.pendingCredentials = { email, password };

        return {
            success: true,
            user: data.user ? { email: data.user.email, uid: data.user.id } : { email },
            requiresVerification: !data.session
        };
    },

    /**
     * Sprawdź, czy użytkownik kliknął link w mailu.
     * @returns {Promise<boolean>}
     */
    async checkVerification() {
        const { data } = await this._sb.auth.getSession();
        if (data.session && data.session.user && data.session.user.email_confirmed_at) {
            this.pendingCredentials = null;
            return true;
        }

        if (!this.pendingCredentials) {
            throw new Error('Brak użytkownika do weryfikacji. Zaloguj się ponownie.');
        }

        const { email, password } = this.pendingCredentials;
        const { error } = await this._sb.auth.signInWithPassword({ email, password });
        if (!error) {
            this.pendingCredentials = null;
            return true;
        }
        if (error.code === 'email_not_confirmed') return false;
        throw this.handleAuthError(error);
    },

    /**
     * Wyślij link potwierdzający ponownie
     */
    async resendVerification(emailOverride) {
        const email = emailOverride || (this.pendingCredentials && this.pendingCredentials.email);
        if (!email) {
            throw new Error('Brak użytkownika do weryfikacji.');
        }
        const { error } = await this._sb.auth.resend({
            type: 'signup',
            email,
            options: { emailRedirectTo: this._redirectUrl() }
        });
        if (error) throw this.handleAuthError(error);
    },

    /**
     * Zaloguj użytkownika
     */
    async login(email, password) {
        const { data, error } = await this._sb.auth.signInWithPassword({ email, password });

        if (error) {
            if (error.code === 'email_not_confirmed') {
                this.pendingCredentials = { email, password };
                try { await this.resendVerification(email); } catch (e) { /* limit wysyłek */ }
                return {
                    success: false,
                    requiresVerification: true,
                    email,
                    message: window.t ? window.t('auth.linkSentRelogin', { email })
                                      : 'Zweryfikuj email linkiem i zaloguj się ponownie.'
                };
            }
            throw this.handleAuthError(error);
        }

        const user = this._wrapUser(data.user);
        this.currentUser = user;

        // Ostatnie logowanie (nie blokuje logowania przy błędzie)
        this._sb.from('profiles')
            .update({ last_login: new Date().toISOString() })
            .eq('id', user.uid)
            .then(() => {}, () => {});

        return {
            success: true,
            user: { email: user.email, uid: user.uid }
        };
    },

    /**
     * Wyślij link do ustawienia nowego hasła
     */
    async sendPasswordReset(email) {
        const { error } = await this._sb.auth.resetPasswordForEmail(email, {
            redirectTo: this._redirectUrl()
        });
        if (error) throw this.handleAuthError(error);
    },

    /**
     * Ustaw nowe hasło (po wejściu z linku resetu hasła)
     */
    async updatePassword(newPassword) {
        const { error } = await this._sb.auth.updateUser({ password: newPassword });
        if (error) throw this.handleAuthError(error);
        this.isPasswordRecovery = false;
    },

    /**
     * Wyloguj użytkownika
     */
    async logout() {
        const { error } = await this._sb.auth.signOut();
        if (error) throw error;
        this.currentUser = null;
    },

    isAuthenticated() {
        return this.currentUser !== null;
    },

    /**
     * Czekaj na ustalenie początkowego stanu autentykacji
     * @returns {Promise<boolean>}
     */
    waitForAuthState() {
        if (this.initialAuthStateDetermined) {
            return Promise.resolve(this.currentUser !== null);
        }
        if (!this.initialAuthStatePromise) {
            return Promise.resolve(false);
        }
        return this.initialAuthStatePromise.then((user) => user !== null);
    },

    getUserId() {
        return this.currentUser ? this.currentUser.uid : null;
    },

    getUserEmail() {
        return this.currentUser ? this.currentUser.email : null;
    },

    /**
     * Ustaw callback dla zmian stanu autentykacji
     * @param {Function} callback - Funkcja callback(user)
     */
    set onAuthStateChanged(callback) {
        this.authStateCallback = callback;
        // Jeśli stan jest już znany, powiadom od razu (jak Firebase)
        if (this.initialAuthStateDetermined && callback) {
            const user = this.currentUser;
            setTimeout(() => callback(user), 0);
        }
    },

    /**
     * Zamiana błędów Supabase Auth na przyjazne komunikaty
     */
    handleAuthError(error) {
        const errorMessages = {
            user_already_exists: 'Ten email jest już zarejestrowany.',
            email_exists: 'Ten email jest już zarejestrowany.',
            email_address_invalid: 'Nieprawidłowy adres email.',
            validation_failed: 'Nieprawidłowy adres email lub hasło.',
            weak_password: 'Hasło jest za słabe: min. 8 znaków, mała i wielka litera, cyfra i znak specjalny.',
            user_banned: 'To konto zostało wyłączone.',
            invalid_credentials: 'Nieprawidłowy email lub hasło.',
            over_email_send_rate_limit: 'Wysłano za dużo maili. Spróbuj ponownie za kilka minut.',
            over_request_rate_limit: 'Zbyt wiele prób. Spróbuj ponownie później.',
            same_password: 'Nowe hasło musi różnić się od poprzedniego.',
            signup_disabled: 'Rejestracja jest wyłączona.'
        };

        if (error && error.name === 'AuthRetryableFetchError') {
            return new Error('Błąd sieci. Sprawdź połączenie internetowe.');
        }
        const message = (error && errorMessages[error.code]) || (error && error.message) || 'Błąd logowania.';
        return new Error(message);
    }
};

// Make globally available
window.Auth = Auth;
