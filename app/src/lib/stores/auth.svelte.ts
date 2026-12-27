import { pb } from '#lib/pocketbase.js';
import type { RecordModel } from 'pocketbase';
import type { User } from '#lib/types.js';
import { prefs } from '#lib/utils/prefs.js';
import { STORAGE_KEYS } from '#lib/constants.js';

// A session confirmed by the server is trusted this long before asking again.
const TRUSTED_FOR = 60 * 60 * 1000;
const CHECK_TIMEOUT = 10_000;

class AuthStore {
    user = $state<User | null>(pb.authStore.record as User | null);
    isValid = $state(pb.authStore.isValid);
    /** Email of the account whose session ran out on this device, until logged in again (or dismissed). */
    expiredEmail = $state<string | null>(prefs.get(STORAGE_KEYS.SESSION_EXPIRED));

    private verifiedAt = 0;
    private check: Promise<boolean> | null = null;
    private expireListeners = new Set<() => void>();

    constructor() {
        // Sync with PocketBase auth store
        pb.authStore.onChange((_token, model) => {
            if (model?.id !== this.user?.id) this.verifiedAt = 0;
            this.user = model as User | null;
            this.isValid = pb.authStore.isValid;
            // Kept after logging out (see the home page), unless the account's
            // groups are removed from this device.
            if (model) {
                prefs.set(STORAGE_KEYS.HAD_ACCOUNT, 'true');
                prefs.set(STORAGE_KEYS.SESSION_EXPIRED, null);
            }
            // Also when it ran out (or came back) in another tab.
            this.expiredEmail = prefs.get(STORAGE_KEYS.SESSION_EXPIRED);
        }, true);
    }

    /** The session ran out: the app asks to log in again. */
    get expired(): boolean {
        return this.expiredEmail !== null;
    }

    /** Go on without the account. */
    dismissExpired() {
        prefs.set(STORAGE_KEYS.SESSION_EXPIRED, null);
        this.expiredEmail = null;
    }

    /** Called just before the session is dropped (`user` is still set). */
    onExpire(callback: () => void) {
        this.expireListeners.add(callback);
        return () => this.expireListeners.delete(callback);
    }

    /**
     * The server no longer accepts the session. Dropped, and said: kept on
     * screen, the app looked logged in while the server saw a guest.
     */
    expire() {
        if (!pb.authStore.token) return;
        this.expireListeners.forEach((listener) => listener());
        prefs.set(STORAGE_KEYS.SESSION_EXPIRED, this.user?.email ?? '');
        pb.authStore.clear();
    }

    logout() {
        prefs.set(STORAGE_KEYS.SESSION_EXPIRED, null);
        pb.authStore.clear();
    }

    /**
     * Replace the logged-in user record (e.g. after a profile update). Goes
     * through the PocketBase auth store so it stays the single source of truth
     * (and is persisted); `user` is then updated by the onChange listener.
     */
    setUser(user: User) {
        pb.authStore.save(pb.authStore.token, user as unknown as RecordModel);
    }

    async loginWithOtp(code: string): Promise<boolean> {
        try {
            const response = await pb.send("/api/login/verify", {
                method: "POST",
                body: { code }
            });

            if (response.token && response.record) {
                pb.authStore.save(response.token, response.record);
                this.verifiedAt = Date.now();
                return true;
            }
            return false;
        } catch (e) {
            console.error("Login with OTP failed", e);
            return false;
        }
    }

    async requestMagicLink(email: string, locale = "en-US"): Promise<void> {
        await pb.send("/api/login/magic-link", {
            method: "POST",
            body: { 
                email, 
                locale,
                url: window.location.origin 
            }
        });
    }
    
    async register(email: string, name: string, participantId?: string, locale = "en"): Promise<void> {
        await pb.send("/api/register", {
            method: "POST",
            body: { 
                email, 
                name,
                participantId,
                locale,
                url: window.location.origin 
            }
        });
    }

    /** On load: renew the session, or notice it ran out. */
    async init(): Promise<void> {
        await this.ensureSession(0);
    }

    /**
     * Whether the server accepts the session (asked again after `maxAge`,
     * which also renews it). PocketBase answers an expired session as a
     * guest's, without any error: check here before relying on the account.
     * False when unknown too (no network, server error): the session is then
     * kept, only a refusal drops it.
     */
    ensureSession(maxAge = TRUSTED_FOR): Promise<boolean> {
        if (!pb.authStore.token) return Promise.resolve(false);
        if (pb.authStore.isValid && Date.now() - this.verifiedAt < maxAge) return Promise.resolve(true);
        this.check ??= this.checkSession().finally(() => (this.check = null));
        return this.check;
    }

    private async checkSession(): Promise<boolean> {
        const token = pb.authStore.token;
        try {
            await pb.collection('users').authRefresh({ requestKey: null, signal: AbortSignal.timeout(CHECK_TIMEOUT) });
            this.verifiedAt = Date.now();
            return true;
        } catch (e) {
            const status = (e as { status?: number }).status;
            // Not when logged in again meanwhile (magic link).
            if ((status === 401 || status === 403) && pb.authStore.token === token) this.expire();
            else console.warn("Could not check the session, keeping it.", e);
            return false;
        }
    }
}

export const auth = new AuthStore();
