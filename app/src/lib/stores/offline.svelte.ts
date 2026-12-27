import { get } from "svelte/store";
import { pb } from "#lib/pocketbase.js";
import { storageService, type PendingAction } from "#lib/services/storage.js";
import { objectToFormData } from "#lib/utils/formData.js";
import { isNetworkError } from "#lib/utils/errors.js";
import { isKimpayId } from "#lib/utils/id.js";
import { locale, t } from "#lib/i18n.js";
import { formatAmount } from "#lib/services/currency.js";
import { toasts } from "#lib/stores/toasts.svelte.js";
import { dependsOn, describeAction, holdsData, relatedActions, targetOf } from "#lib/stores/queue.js";

/** Returned by `write` when the change was queued instead of sent. */
export const QUEUED = Symbol("queued");

/** How to replay a write that cannot be sent now (see `queueAction`). */
export interface QueuedWrite {
    type: PendingAction["type"];
    payload: Record<string, unknown>;
    kimpayId: string;
    id?: string;
    /** Carries photos: as long as the upload needs, then */
    upload?: boolean;
}

// A replay failing on a server error is never given up: retried after 30 s,
// 2 min, then every 10 min (and whenever the app is opened again).
const RETRY_DELAYS = [30_000, 120_000, 600_000];
// From this many failures on, an action no longer holds up those that do not
// need it: one the server keeps failing on would block everything else.
const STUCK_ATTEMPTS = 5;
// A write still unanswered after this long (weak signal) is treated as sent
// without network: queued, or kept queued.
const WRITE_TIMEOUT = 15_000;
// The same for a queued write with photos, longer to send.
const UPLOAD_TIMEOUT = 120_000;
// Cross-tab lock: a single tab (or PWA window) replays the shared queue at a time.
const QUEUE_LOCK = "kimpay-offline-queue";

// Collection of the record each creation makes (to check it already exists).
const CREATED_IN: Partial<Record<PendingAction["type"], string>> = {
    CREATE_EXPENSE: "expenses",
    CREATE_PARTICIPANT: "participants",
    CREATE_KIMPAY: "kimpays",
};

/** Same shape as a PocketBase network error (see isNetworkError). */
const offlineError = () => Object.assign(new Error("Offline"), { status: 0 });

/**
 * Fails like a network error when `request` takes too long. The request is
 * not cancelled and may still go through: replaying it is safe (see
 * `alreadyApplied`).
 */
function withTimeout<T>(request: Promise<T>, delay = WRITE_TIMEOUT): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(offlineError()), delay);
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

/** Server errors worth retrying (overloaded, restarting, rate limited...). */
const isTransient = (status: number | undefined) =>
    status === undefined || status === 0 || status === 408 || status === 429 || status >= 500;

type Outcome = "done" | "rejected" | "stuck" | "wait";

class OfflineStore {
    isOffline = $state(false);
    isSyncing = $state(false);
    // What the browser says of the network, read again at each change.
    private browserOnline = $state(true);

    /**
     * Offline mode although the network works: Kimpay itself does not answer.
     * Changes nothing to how the app behaves, only to what it says.
     */
    get serverDown() {
        return this.isOffline && this.browserOnline;
    }

    /** The queue as last read: what waits to be sent, and what was refused. */
    private actions = $state.raw<PendingAction[]>([]);
    /** Waiting to be sent, in order. */
    pending = $derived(this.actions.filter((a) => !a.refusedAt));
    /** Refused by the server: kept until retried or dropped by the user. */
    refused = $derived(this.actions.filter((a) => a.refusedAt));

    private healthCheckInterval: ReturnType<typeof setInterval> | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;
    private retryTimerAt = 0;
    // The app was just opened, or came back on screen: no need to wait for
    // the time of the next try.
    private retryNow = true;
    // Stuck actions the last replay stepped over (see STUCK_ATTEMPTS).
    private stuck: PendingAction[] = [];
    private syncRun: Promise<boolean> | null = null;
    // The queue was found empty by the last replay, and nothing was queued
    // here since: writes are then sent at once, without first reading the
    // queue (a page closed right after a change would otherwise lose the
    // request before it leaves).
    private queueEmpty = false;
    private syncedListeners = new Set<(rejected: PendingAction[]) => void>();

    constructor() {
        if (typeof window !== "undefined") {
            this.setOffline(!navigator.onLine);
            window.addEventListener("online", () => this.setOffline(false));
            window.addEventListener("offline", () => this.setOffline(true));
            void this.loadQueue();
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState !== "visible" || this.pending.length === 0) return;
                this.retryNow = true;
                this.processPendingQueue();
            });

            // Global Network Error Interceptor
            const originalSend = pb.send;
            pb.send = async <T = unknown>(
                path: string,
                options: Record<string, unknown>,
            ): Promise<T> => {
                try {
                    const result = await originalSend.call(pb, path, options);
                    if (this.isOffline && path !== "/api/health") {
                        this.setOffline(false);
                    }
                    return result as T;
                } catch (e: unknown) {
                    // A request that never reached the server switches to
                    // offline mode, even when the browser claims to be online
                    // (weak signal, captive portal, server down): the health
                    // check switches back. Not a cancelled request, nor a
                    // server-side error (see isNetworkError).
                    if (isNetworkError(e)) {
                        this.setOffline(true);
                    }
                    throw e;
                }
            };
        }
    }

    setOffline(status: boolean) {
        if (typeof navigator !== "undefined") this.browserOnline = navigator.onLine;
        if (this.isOffline === status) return;
        this.isOffline = status;

        if (status) {
            this.startHealthCheck();
        } else {
            this.stopHealthCheck();
            // Views refresh once the queue has been replayed (and even when
            // it was empty: changes made elsewhere meanwhile).
            this.processPendingQueue().then(() => this.notifySynced([]));
        }
    }

    /**
     * Called once the app is back online, and whenever queued writes have
     * been replayed (with those the server rejected), so views can refresh.
     * Returns an unsubscribe function.
     */
    onSynced(callback: (rejected: PendingAction[]) => void) {
        this.syncedListeners.add(callback);
        return () => this.syncedListeners.delete(callback);
    }

    private notifySynced(rejected: PendingAction[]) {
        this.syncedListeners.forEach((listener) => listener(rejected));
    }

    private startHealthCheck() {
        if (this.healthCheckInterval) return;
        this.healthCheckInterval = setInterval(async () => {
            try {
                const health = await pb.health.check({ requestKey: null });
                if (health.code === 200) {
                    this.setOffline(false);
                }
            } catch (_) {
                // Still offline
            }
        }, 3000);
    }

    private stopHealthCheck() {
        if (this.healthCheckInterval) {
            clearInterval(this.healthCheckInterval);
            this.healthCheckInterval = null;
        }
    }

    /**
     * Perform a write online, or queue it to replay later: when offline, when
     * earlier writes are still queued (they go first, in order), or when the
     * request fails for lack of network or takes too long. Returns the online
     * result, or QUEUED. Without `queued` (e.g. photos added to an expense),
     * it fails with a network error instead, and is never timed out; nor is
     * one that uploads.
     */
    async write<T>(
        runOnline: () => Promise<T>,
        queued: QueuedWrite | null,
    ): Promise<T | typeof QUEUED> {
        let ready =
            !this.isOffline && this.queueEmpty && !this.syncRun
                ? true
                : await this.processPendingQueue();
        // It needs an action still stuck in the queue: after it, then.
        if (ready && queued && this.stuck.some((a) => dependsOn({ ...queued, id: queued.id ?? "" }, a))) {
            ready = false;
        }
        if (ready) {
            try {
                return await (queued && !queued.upload ? withTimeout(runOnline()) : runOnline());
            } catch (e) {
                // The request may have reached the server (only the response
                // was lost): replaying it is safe, see `alreadyApplied`.
                if (!queued || !isNetworkError(e)) throw e;
                // Also on a timeout: the health check tells when it is back.
                this.setOffline(true);
            }
        } else if (!queued) {
            throw offlineError();
        }
        await this.queueAction(queued);
        return QUEUED;
    }

    /**
     * Queue a write to replay when back online. `id` is the action id; for
     * creations it is the (client-generated) id of the record to create.
     */
    private async queueAction({ type, payload, kimpayId, id }: QueuedWrite) {
        this.queueEmpty = false;
        await storageService.savePendingAction({
            id: id || `action_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
            type,
            // IndexedDB cannot clone Svelte proxies.
            payload: $state.snapshot(payload),
            timestamp: Date.now(),
            kimpayId,
        });
        // A replay ending meanwhile may have found the queue empty.
        this.queueEmpty = false;
        await this.loadQueue();
        void this.processPendingQueue();
    }

    /** Read the queue again (see `pending` and `refused`). */
    async loadQueue(): Promise<void> {
        this.actions = await storageService.getPendingActions();
    }

    /**
     * Send a refused action again, with those tied to it (the member it was
     * paid by, refused too). Under the same id: never created twice.
     */
    async retryRefused(id: string): Promise<void> {
        // The replay running may have just refused it: it would not try again.
        await this.syncRun;
        this.queueEmpty = false;
        await storageService.requeueActions(relatedActions(this.refused, id).map((a) => a.id));
        await this.loadQueue();
    }

    /** An action that was done after all: nothing left to send. */
    async markDone(id: string): Promise<void> {
        await storageService.removePendingAction(id);
        await this.loadQueue();
    }

    /**
     * Drop a refused action for good, and the changes queued to what it
     * creates (all of a group's when it creates the group).
     */
    async dropRefused(id: string): Promise<void> {
        const action = this.actions.find((a) => a.id === id);
        if (!action) return;
        const target = targetOf(action);
        const dropped = this.actions.filter(
            (a) =>
                a.id === id ||
                (action.type === "CREATE_KIMPAY" && a.kimpayId === action.kimpayId) ||
                (action.type.startsWith("CREATE_") && targetOf(a) === target),
        );
        for (const a of dropped) await storageService.removePendingAction(a.id);
        await this.loadQueue();
    }

    /**
     * Replay the queued writes, in order. Resolves to true once nothing is
     * left to wait for (refused and stuck actions apart), false when it has to
     * wait (offline, or a server error to retry later). Concurrent calls share
     * the same run.
     */
    processPendingQueue(): Promise<boolean> {
        if (this.isOffline) return Promise.resolve(false);
        this.syncRun ??= this.exclusive(() => this.replayQueue()).finally(() => {
            this.syncRun = null;
        });
        return this.syncRun;
    }

    /** Run `fn` holding the cross-tab queue lock (when the browser has one). */
    private exclusive<T>(fn: () => Promise<T>): Promise<T> {
        if (typeof navigator === "undefined" || !navigator.locks) return fn();
        return navigator.locks.request(QUEUE_LOCK, fn);
    }

    private async replayQueue(): Promise<boolean> {
        this.isSyncing = true;
        const rejected: PendingAction[] = [];
        // Legacy queues may still reference "temp_" ids created before ids
        // were generated client-side: map them to the real ids as we go.
        const idMapping: Record<string, string> = {};
        // Each action is handled once per run, even if its removal failed.
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local bookkeeping
        const handled = new Set<string>();
        const stuck: PendingAction[] = [];
        let done = false;
        const retryNow = this.retryNow;
        this.retryNow = false;
        this.clearRetry();

        try {
            // The queue is read again each time: other tabs may queue meanwhile.
            while (!this.isOffline) {
                await this.loadQueue();
                const action = this.pending.find((a) => !stuck.some((s) => s.id === a.id));
                if (!action) {
                    done = true;
                    break;
                }
                if (handled.has(action.id)) break;
                if (stuck.some((s) => dependsOn(action, s))) {
                    stuck.push(action);
                    continue;
                }
                if (!retryNow && action.retryAt && action.retryAt > Date.now()) {
                    this.scheduleRetry(action.retryAt);
                    if ((action.attempts ?? 0) < STUCK_ATTEMPTS) break;
                    stuck.push(action);
                    continue;
                }
                handled.add(action.id);

                const outcome = await this.replay(action, idMapping);
                if (outcome === "wait") break;
                if (outcome === "stuck") {
                    stuck.push(action);
                    continue;
                }
                if (outcome === "rejected") {
                    rejected.push(action);
                    if (holdsData(action)) {
                        await storageService.updatePendingAction(action.id, { refusedAt: Date.now() });
                        continue;
                    }
                }
                await storageService.removePendingAction(action.id);
            }
        } finally {
            this.isSyncing = false;
            if (handled.size > 0) await this.loadQueue();
            if (rejected.length > 0) toasts.error(this.rejectedMessage(rejected), 8000);
            if (handled.size > 0) this.notifySynced(rejected);
        }
        this.stuck = stuck;
        this.queueEmpty = done && stuck.length === 0;
        return done;
    }

    /** "Not saved: Groceries, €42.00", or how many when there are several. */
    private rejectedMessage(rejected: PendingAction[]): string {
        const translate = get(t);
        const [only] = rejected;
        const { status, name, reimbursement, amount, currency } = describeAction(only!);
        const what = reimbursement ? translate("balance.reimbursement") : name;
        if (rejected.length > 1 || !holdsData(only!) || !what) {
            return translate("toast.offline_rejected", { count: String(rejected.length) });
        }
        return translate("refused.toast", {
            status: translate(status),
            what: amount === null ? what : `${what}, ${formatAmount(amount, currency, get(locale))}`,
        });
    }

    private async replay(
        action: PendingAction,
        idMapping: Record<string, string>,
    ): Promise<Outcome> {
        try {
            const uploads = Array.isArray(action.payload.photos) && action.payload.photos.length > 0;
            await withTimeout(this.send(action, idMapping), uploads ? UPLOAD_TIMEOUT : WRITE_TIMEOUT);
            return "done";
        } catch (e) {
            // Offline again (or no answer): keep this and the following
            // actions, in order, for the next attempt.
            if (isNetworkError(e)) {
                this.setOffline(true);
                return "wait";
            }

            const status = (e as { status?: number }).status;
            const applied = await this.alreadyApplied(action, status);
            if (applied) return "done";
            if (this.isOffline) return "wait";

            if (isTransient(status) || applied === null) {
                // Blocks the queue (order matters) until the retry.
                console.warn("Offline action failed, retrying later", action.id, e);
                const attempts = (action.attempts ?? 0) + 1;
                const retryAt = Date.now() + RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length) - 1]!;
                await storageService.updatePendingAction(action.id, { attempts, retryAt });
                this.scheduleRetry(retryAt);
                return attempts < STUCK_ATTEMPTS ? "wait" : "stuck";
            }
            // Refused for good (deleted meanwhile, invalid...): retrying by
            // itself would fail forever. The user decides (see `refused`).
            console.error("Offline action refused", action, e);
            return "rejected";
        }
    }

    private async send(action: PendingAction, idMapping: Record<string, string>) {
        const mapId = (id: unknown) =>
            typeof id === "string" && id in idMapping ? idMapping[id] : id;
        const payload = { ...action.payload };
        payload.payer = mapId(payload.payer);
        payload.created_by = mapId(payload.created_by);
        if (Array.isArray(payload.involved)) {
            payload.involved = payload.involved.map(mapId);
        }
        const targetId = mapId(payload.id) as string;
        // No auto-cancellation: an aborted replay would look like a failure.
        const options = { requestKey: null };

        if (action.type === "CREATE_PARTICIPANT") {
            // Linked to the account logged in when queued: unlinked if that
            // session is gone (expired, logged out), which the server would
            // reject. It can be claimed again after logging in.
            if (
                payload.user &&
                (!pb.authStore.isValid || payload.user !== pb.authStore.record?.id)
            ) {
                delete payload.user;
            }
            const record = await pb.collection("participants").create(payload, options);
            idMapping[action.id] = record.id;
        } else if (action.type === "CREATE_EXPENSE") {
            const formData = new FormData();
            if (!action.id.startsWith("temp_")) {
                formData.append("id", action.id);
            }
            objectToFormData(payload, formData);
            const create = () => pb.collection("expenses").create(formData, options);
            const record = await create().catch((e) => {
                // Whoever added it left the group since: no reason to refuse it.
                if (!(e as { response?: { data?: Record<string, unknown> } }).response?.data?.created_by) throw e;
                formData.delete("created_by");
                return create();
            });
            idMapping[action.id] = record.id;
        } else if (action.type === "DELETE_EXPENSE") {
            await pb.collection("expenses").delete(targetId, options);
        } else if (action.type === "UPDATE_EXPENSE") {
            const {
                id: _id,
                newPhotos: _newPhotos,
                deletedPhotos,
                ...updateData
            } = payload;
            const formData = objectToFormData(updateData);
            if (Array.isArray(deletedPhotos)) {
                deletedPhotos.forEach((photo: string) => {
                    formData.append("photos-", photo);
                });
            }
            await pb.collection("expenses").update(targetId, formData, options);
        } else if (action.type === "DELETE_PARTICIPANT") {
            await pb.collection("participants").delete(targetId, options);
        } else if (action.type === "UPDATE_PARTICIPANT") {
            const { id: _id, ...updateData } = payload;
            await pb.collection("participants").update(targetId, updateData, options);
        } else if (action.type === "CREATE_KIMPAY") {
            if (payload.creator) {
                const create = (body: Record<string, unknown>, headers = {}) =>
                    pb.send("/api/kimpay/create", { method: "POST", body, headers, ...options });
                try {
                    await create(payload);
                } catch (e) {
                    // The session ran out since: created as a guest rather
                    // than lost. The creator key kept on this device gives it
                    // to the account on the next login.
                    if ((e as { status?: number }).status !== 401) throw e;
                    const { account: _account, ...guest } = payload;
                    await create(guest, { Authorization: "" });
                }
            } else {
                // Legacy queue: participants and created_by follow as actions.
                await pb.collection("kimpays").create(payload, options);
            }
        } else if (action.type === "UPDATE_KIMPAY") {
            await pb.collection("kimpays").update(action.kimpayId, payload, options);
        } else if (action.type === "DELETE_KIMPAY") {
            await pb.collection("kimpays").delete(action.kimpayId, options);
        }
    }

    /**
     * Whether a replay failed because the write was already applied: its
     * first try reached the server, only the response was lost. null when the
     * server cannot tell now.
     */
    private async alreadyApplied(action: PendingAction, status: number | undefined): Promise<boolean | null> {
        if (action.type.startsWith("DELETE_")) return status === 404;

        const collection = CREATED_IN[action.type];
        // Creations with a client-generated id only (record id format).
        if (!collection || status !== 400 || !isKimpayId(action.id)) return false;
        try {
            await pb.collection(collection).getOne(action.id, { fields: "id", requestKey: null });
            return true;
        } catch (e) {
            return isTransient((e as { status?: number }).status) ? null : false;
        }
    }

    /** Replay the queue at this time, unless it already will before. */
    private scheduleRetry(at: number) {
        if (this.retryTimer && this.retryTimerAt <= at) return;
        this.clearRetry();
        this.retryTimerAt = at;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.processPendingQueue();
        }, at - Date.now());
    }

    private clearRetry() {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = null;
    }
}

export const offlineStore = new OfflineStore();
