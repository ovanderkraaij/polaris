import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { readonly } from 'vue';

// Hard bound on the auth probes so a slow/hung backend can't block first paint
// (main.ts gates app.mount on initAuth resolving).
const AUTH_FETCH_TIMEOUT_MS = 4000;
const USER_KEY = 'user';

export const useStore = defineStore("store", () => {
    const version = ref("roadmaps");

    const setStoreVersion = (newVersion: string) => {
        version.value = newVersion;
    };

    // Tri-state auth. Starts 'loading'; initAuth() resolves it. The app is
    // mounted (main.ts) only AFTER initAuth resolves, so 'loading' is not a
    // render state under normal operation (no post-OIDC-redirect flash, no
    // stale-cache privilege).
    const authStatus = ref<'loading' | 'authenticated' | 'anonymous'>('loading');
    const username = ref("");
    const role = ref("");

    // Auth mode learned from GET /api/auth/config.
    const oidcEnabled = ref(false);
    const passwordLoginEnabled = ref(true);

    // Backward-compat for the many `store.authenticated` reads; derived from the
    // tri-state so it can never disagree with authStatus.
    const authenticated = computed(() => authStatus.value === 'authenticated');

    // Role selector — ONLY truthy while authenticated. Role-gated controls must
    // read this, never `role` directly, so nothing renders privileged during
    // loading or from a stale cache.
    const effectiveRole = computed(() => (authStatus.value === 'authenticated' ? role.value : ''));

    const applyUser = (user: { username: string; role: string }) => {
        username.value = user.username;
        role.value = user.role;
        authStatus.value = 'authenticated';
    };

    /** Per-tab session in file/ldap mode so two tabs can use different logins. */
    function readCachedUser(): { username: string; role: string } | null {
        try {
            const raw =
                sessionStorage.getItem(USER_KEY) ||
                localStorage.getItem(USER_KEY);
            if (!raw) return null;
            const user = JSON.parse(raw);
            if (!oidcEnabled.value) {
                sessionStorage.setItem(USER_KEY, raw);
                localStorage.removeItem(USER_KEY);
            }
            return user;
        } catch {
            return null;
        }
    }

    function persistCachedUser(user: { username: string; role: string }) {
        const raw = JSON.stringify(user);
        if (oidcEnabled.value) {
            localStorage.setItem(USER_KEY, raw);
        } else {
            sessionStorage.setItem(USER_KEY, raw);
            localStorage.removeItem(USER_KEY);
        }
    }

    // Password login (file/ldap, or OIDC break-glass): persist the cosmetic cache.
    const setUser = (user: { username: string; role: string }) => {
        applyUser(user);
        persistCachedUser(user);
    };

    const clearAuth = () => {
        username.value = "";
        role.value = "";
        authStatus.value = 'anonymous';
        sessionStorage.removeItem(USER_KEY);
        localStorage.removeItem(USER_KEY);
    };

    // fetch with a hard timeout; aborts (and thus throws) if the backend is slow.
    const fetchWithTimeout = async (url: string, opts: RequestInit = {}): Promise<Response> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), AUTH_FETCH_TIMEOUT_MS);
        try {
            return await fetch(url, { ...opts, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    };

    const fetchAuthConfig = async (): Promise<{ oidcEnabled: boolean; passwordLoginEnabled: boolean } | null> => {
        try {
            const res = await fetchWithTimeout('/api/auth/config');
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null; // network error / timeout -> caller falls back to file mode
        }
    };

    // Resolve auth once at startup. NEVER throws. main.ts awaits this before
    // mounting the app.
    const initAuth = async () => {
        const cfg = await fetchAuthConfig();
        // Unreachable/failed config -> behave as file/ldap (today's localStorage).
        oidcEnabled.value = Boolean(cfg && cfg.oidcEnabled);
        passwordLoginEnabled.value = cfg ? Boolean(cfg.passwordLoginEnabled) : true;

        if (!oidcEnabled.value) {
            // file/ldap: cached credentials are the source of truth.
            const cached = readCachedUser();
            if (cached && cached.username) {
                applyUser(cached);
            } else {
                authStatus.value = 'anonymous';
            }
            return;
        }

        // OIDC: /api/me is authoritative; localStorage is only a cosmetic cache.
        try {
            const res = await fetchWithTimeout('/api/me', { headers: { Accept: 'application/json' } });
            if (res.ok) {
                const data = await res.json();
                if (data && data.authenticated && data.user) {
                    applyUser(data.user);
                    localStorage.setItem(USER_KEY, JSON.stringify({
                        username: data.user.username,
                        role: data.user.role,
                    }));
                    return;
                }
            }
            clearAuth();
        } catch {
            clearAuth();
        }
    };

    // Mode-aware logout. file/ldap: clear locally, NO network (as today). OIDC:
    // POST /api/logout (server destroys the session + closes its WS sockets),
    // clear locally, and return any Keycloak end-session URL for the CALLER to
    // optionally redirect to (explicit logout redirects; inactivity does not).
    const logout = async (): Promise<{ endSessionUrl?: string }> => {
        if (!oidcEnabled.value) {
            clearAuth();
            return {};
        }
        let endSessionUrl: string | undefined;
        try {
            const res = await fetch('/api/logout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                endSessionUrl = data && data.endSessionUrl;
            }
        } catch {
            // ignore — still clear local state below
        }
        clearAuth();
        return { endSessionUrl };
    };

    return {
        version: readonly(version),
        setStoreVersion,
        authStatus,
        authenticated,
        username,
        role,
        effectiveRole,
        oidcEnabled,
        passwordLoginEnabled,
        setUser,
        logout,
        initAuth,
    };
});
