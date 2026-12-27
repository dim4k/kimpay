import { pb } from "#lib/pocketbase.js";
import type { RecentKimpay, Participant } from "#lib/types.js";
import { asRecentKimpay } from "#lib/types.js";
import { storageService } from "#lib/services/storage.js";
import { offlineStore } from "#lib/stores/offline.svelte.js";
import { auth } from "#lib/stores/auth.svelte.js";
import { activeKimpayGlobal } from "#lib/stores/activeKimpayGlobal.svelte.js";
import { isNetworkError } from "#lib/utils/errors.js";

// Coming back to the app: the list is not read again sooner than this.
const REFRESH_EVERY = 10_000;

// PocketBase writes "2026-01-31 10:00:00Z", the app "2026-01-31T10:00:00Z".
const stamp = (k: RecentKimpay) => (k.updated ?? "").replace(" ", "T");

class RecentsStore {
    private list: RecentKimpay[] = $state([]);
    /** The latest changed first: the same order on every device. */
    recentKimpays: RecentKimpay[] = $derived(
        [...this.list].sort((a, b) => (stamp(a) < stamp(b) ? 1 : stamp(a) > stamp(b) ? -1 : 0)),
    );
    loading = $state(false);
    /** The load running only updates a list already shown (see refresh). */
    refreshing = $state(false);
    initialized = $state(false);

    // Loaded without the server (offline, or unreachable): validated and
    // subscribed to once back online.
    private needsServer = false;
    // A forced reload asked for while one was running: done right after it.
    private reloadQueued = false;
    private loadedAt = 0;
    private userId = pb.authStore.record?.id ?? null;

    constructor() {
        offlineStore.onSynced(() => {
            if (this.needsServer && !this.loading) this.init(true);
        });
        // Logged in, here or in another tab: bring in the account's Kimpays
        // (the first load, if still to come, will do it).
        pb.authStore.onChange((_token, record) => {
            const userId = record?.id ?? null;
            if (userId === this.userId) return;
            this.userId = userId;
            if (userId && (this.initialized || this.loading)) this.init(true);
        });
    }

    /** Back to the app or to the home page: what changed on other devices meanwhile. */
    async refresh() {
        if (!this.initialized || this.loading || offlineStore.isOffline) return;
        if (Date.now() - this.loadedAt < REFRESH_EVERY) return;
        this.refreshing = true;
        try {
            await this.init(true);
        } finally {
            this.refreshing = false;
        }
    }

    async init(force = false) {
        if (this.loading) {
            if (force) this.reloadQueued = true;
            return;
        }
        if (this.initialized && !force) return;

        try {
            this.loading = true;
            
            // 1. Load from IndexedDB first
            const localIds = await storageService.getRecentKimpayIds();
            
            // Load from cache immediately for fast display
            if (localIds.length > 0 && !this.refreshing) {
                await this.loadFromCache(localIds);
            }

            // Offline mode: stop here
            if (offlineStore.isOffline) {
                this.needsServer = true;
                this.initialized = true;
                return;
            }

            // 2. For logged-in users: also sync with their account
            const accountSynced = auth.user ? await this.syncWithAccount() : true;

            // 3. Validate and update local Kimpays with fresh data (read again:
            // the account sync may have added or forgotten some)
            const keptIds = await storageService.getRecentKimpayIds();
            const validated =
                keptIds.length > 0 ? await this.validateAndUpdateFromServer(keptIds) : true;

            this.needsServer = !accountSynced || !validated;
            this.initialized = true;

            // 4. Subscribe to realtime updates
            this.subscribeToKimpays();
        } catch (e) {
            console.error("Failed to load kimpays", e);
        } finally {
            this.loading = false;
            this.loadedAt = Date.now();
            if (this.reloadQueued) {
                this.reloadQueued = false;
                this.init(true);
            }
        }
    }

    /**
     * Merge the Kimpays linked to the user's account, and forget those left
     * from another device. Returns false when the server was unreachable.
     */
    private async syncWithAccount(): Promise<boolean> {
        // An expired session reads as "no Kimpay at all", not as an error.
        if (!(await auth.ensureSession())) return !auth.user;
        const userId = auth.user!.id;
        let linked: Participant[];
        try {
            linked = await pb.collection("participants").getFullList<Participant>({
                filter: pb.filter("user = {:userId}", { userId }),
                sort: "-created",
                expand: "kimpay",
                requestKey: null,
            });
        } catch (e) {
            console.warn("Could not fetch account kimpays", e);
            return !isNetworkError(e);
        }

        try {
            const linkedIds = new Set(linked.map((p) => p.id));
            for (const participant of linked) {
                const kimpay = participant.expand?.kimpay;
                if (!kimpay) continue;

                // Check if we already have this kimpay
                const existing = this.list.find(k => k.id === kimpay.id);
                if (!existing) {
                    // Add to list
                    const recentKimpay: RecentKimpay = {
                        id: kimpay.id,
                        name: kimpay.name,
                        created_by: kimpay.created_by,
                        updated: kimpay.updated,
                    };
                    if (kimpay.icon) recentKimpay.icon = kimpay.icon;
                    this.list = [recentKimpay, ...this.list];
                }

                // This device is who the account is in the group.
                const mine = await storageService.getMyParticipantId(kimpay.id);
                if (!mine || !linkedIds.has(mine)) {
                    const active = activeKimpayGlobal.instance;
                    if (active?.id === kimpay.id) await active.setMyParticipant(participant.id);
                    else await storageService.setMyParticipantId(kimpay.id, participant.id);
                }
            }

            // Left from another device: my identity in the group was linked to
            // this account on my last visit, and the account has no participant
            // there anymore (only its owner can unlink it). Groups only opened
            // by link (identity never linked) are kept.
            const left: string[] = [];
            const linkedKimpays = new Set(linked.map((p) => p.kimpay));
            for (const id of await storageService.getRecentKimpayIds()) {
                if (linkedKimpays.has(id) || activeKimpayGlobal.instance?.id === id) continue;
                const cached = await storageService.getKimpayData(id);
                const me = cached?.expand?.participants_via_kimpay?.find(
                    (p) => p.id === cached.myParticipantId
                );
                if (me?.user === userId) left.push(id);
            }
            // Removes local copies: only if the session was still good.
            if (left.length > 0 && (await auth.ensureSession(0))) {
                for (const id of left) await this.forget(id);
            }
        } catch (e) {
            console.warn("Could not sync account kimpays", e);
        }
        return true;
    }

    /**
     * Validate local Kimpays against server and update with fresh data.
     * Returns false when the server was unreachable.
     */
    private async validateAndUpdateFromServer(ids: string[]): Promise<boolean> {
        const promises = ids.map((id) =>
            pb
                .collection("kimpays")
                .getOne(id, { requestKey: null })
                .then((data) => ({
                    id,
                    data: asRecentKimpay(data),
                    status: "found" as const,
                }))
                .catch((err) => {
                    if (err.status === 0)
                        return { id, status: "network_error" as const };
                    if (err.status === 404 || err.status === 403)
                        return { id, status: "missing" as const };
                    return { id, status: "error" as const };
                })
        );

        const results = await Promise.all(promises);

        // Server unreachable: keep the cached list as-is (the request
        // interceptor has switched to offline mode, see offlineStore).
        if (results.some((r) => r.status === "network_error")) return false;

        const fetchedItems = results
            .filter(
                (r): r is { id: string; data: RecentKimpay; status: "found" } =>
                    r.status === "found"
            )
            .map((r) => r.data);

        // Merge fetched data with the list. A Kimpay may not be listed yet:
        // right after creating/joining one, its local entry only holds the
        // identity until the group page has cached its data.
        for (const item of fetchedItems) {
            this.addRecentKimpay(item);
        }

        // Remove missing items, except groups created offline that the
        // server does not know yet (their creation is still queued).
        const queuedIds = new Set(
            (await storageService.getPendingActions())
                .filter((a) => a.type === "CREATE_KIMPAY")
                .map((a) => a.kimpayId)
        );
        const missingIds = results
            .filter((r) => r.status === "missing" && !queuedIds.has(r.id))
            .map((r) => r.id);

        missingIds.forEach((id) => {
            storageService.removeRecentKimpay(id);
            this.removeRecentKimpay(id);
        });
        return true;
    }

    private subscribeToKimpays() {
        this.list.forEach((item) => this.subscribeTo(item.id));
    }

    /** Realtime subscriptions by Kimpay id (at most one per Kimpay). */
    private subscriptions = new Map<string, Promise<(() => void) | null>>();

    private subscribeTo(id: string) {
        if (this.subscriptions.has(id)) return;
        this.subscriptions.set(
            id,
            pb
                .collection("kimpays")
                .subscribe(id, (e) => {
                    if (e.action === "update") {
                        this.updateRecentKimpay(asRecentKimpay(e.record));
                    } else if (e.action === "delete") {
                        this.removeRecentKimpay(e.record.id);
                    }
                })
                .catch((err) => {
                    console.warn("Failed to subscribe to", id, err);
                    this.subscriptions.delete(id);
                    return null;
                }),
        );
    }

    private unsubscribeFrom(id: string) {
        const unsubscribe = this.subscriptions.get(id);
        if (!unsubscribe) return;
        this.subscriptions.delete(id);
        unsubscribe.then((fn) => fn?.());
    }

    private async loadFromCache(ids: string[]) {
        const offlineItems: RecentKimpay[] = [];
        for (const id of ids) {
            const cached = await storageService.getKimpayData(id);
            if (cached && cached.name) {
                const item: RecentKimpay = {
                    id: cached.id,
                    name: cached.name,
                    created_by: cached.created_by,
                    updated: cached.updated,
                };
                if (cached.icon) item.icon = cached.icon;
                offlineItems.push(item);
            }
        }
        this.list = offlineItems;
    }

    /** Forget a Kimpay on this device (list and local cache). */
    async forget(id: string) {
        this.removeRecentKimpay(id);
        await storageService.removeRecentKimpay(id);
    }

    removeRecentKimpay(id: string) {
        this.list = this.list.filter((k) => k.id !== id);
        this.unsubscribeFrom(id);
    }

    addRecentKimpay(kimpay: RecentKimpay) {
        if (!kimpay || !kimpay.id) return;
        if (!this.list.find((k) => k.id === kimpay.id)) {
            // Just created: no date yet.
            this.list = [{ updated: new Date().toISOString(), ...kimpay }, ...this.list];
            if (!offlineStore.isOffline) this.subscribeTo(kimpay.id);
        } else {
            this.updateRecentKimpay(kimpay);
        }
    }

    updateRecentKimpay(kimpay: RecentKimpay) {
        if (!kimpay || !kimpay.id) return;
        this.list = this.list.map((k) =>
            k.id === kimpay.id ? { ...k, ...kimpay } : k
        );
    }
}

export const recentsStore = new RecentsStore();
