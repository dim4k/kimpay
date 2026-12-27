import type { Kimpay } from "#lib/types.js";
import { STORAGE_KEYS } from "#lib/constants.js";
import { isKimpayId } from "#lib/utils/id.js";
import { get, set, del, keys, update } from "idb-keyval";

export interface PendingAction {
    id: string; // Unique ID for the action itself
    type:
        | "CREATE_EXPENSE"
        | "UPDATE_EXPENSE"
        | "CREATE_PARTICIPANT"
        | "DELETE_PARTICIPANT"
        | "DELETE_EXPENSE"
        | "UPDATE_KIMPAY"
        | "DELETE_KIMPAY"
        | "UPDATE_PARTICIPANT"
        | "CREATE_KIMPAY";
    payload: Record<string, unknown>; // The data needed to perform the action (e.g. FormData as object)
    timestamp: number;
    kimpayId: string;
    attempts?: number; // Failed replays so far (transient server errors)
    retryAt?: number; // Not replayed before this time (ms) after such a failure
    refusedAt?: number; // Refused by the server (ms): kept, but only replayed when asked
}

const { KIMPAY_DATA_PREFIX, OWNER_KEY_PREFIX, OFFLINE_QUEUE, LEGACY_MY_KIMPAYS } = STORAGE_KEYS;

export const storageService = {
    // --- Migration ---
    migrate: async (): Promise<boolean> => {
        if (typeof localStorage === "undefined") return false;

        // Check for legacy data in localStorage
        const hasLegacyMyKimpays = localStorage.getItem(LEGACY_MY_KIMPAYS);
        const hasQueue = localStorage.getItem(OFFLINE_QUEUE);

        let hasKimpayData = false;
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(KIMPAY_DATA_PREFIX)) {
                hasKimpayData = true;
                break;
            }
        }

        // Also check IndexedDB for legacy my_kimpays key
        const hasLegacyIndexedDB = await get<Record<string, string>>(LEGACY_MY_KIMPAYS);

        if (!hasLegacyMyKimpays && !hasQueue && !hasKimpayData && !hasLegacyIndexedDB) return false;

        console.log("Migrating storage...");

        try {
            // 1. Migrate localStorage to IndexedDB (if any)
            if (hasQueue) {
                await set(OFFLINE_QUEUE, JSON.parse(hasQueue));
                localStorage.removeItem(OFFLINE_QUEUE);
            }

            const keysToRemove: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith(KIMPAY_DATA_PREFIX)) {
                    const val = localStorage.getItem(key);
                    if (val) {
                        await set(key, JSON.parse(val));
                        keysToRemove.push(key);
                    }
                }
            }
            keysToRemove.forEach((k) => localStorage.removeItem(k));

            // 2. Migrate legacy my_kimpays mapping into kimpay objects
            let legacyMap: Record<string, string> = {};
            
            if (hasLegacyMyKimpays) {
                legacyMap = JSON.parse(hasLegacyMyKimpays);
                localStorage.removeItem(LEGACY_MY_KIMPAYS);
            } else if (hasLegacyIndexedDB) {
                legacyMap = hasLegacyIndexedDB;
            }

            // Merge participantIds into existing kimpay data
            for (const [kimpayId, participantId] of Object.entries(legacyMap)) {
                if (!isKimpayId(kimpayId)) continue;
                
                const existing = await get<Kimpay>(`${KIMPAY_DATA_PREFIX}${kimpayId}`);
                if (existing) {
                    existing.myParticipantId = participantId;
                    await set(`${KIMPAY_DATA_PREFIX}${kimpayId}`, existing);
                } else {
                    // Create minimal entry for kimpays we don't have cached
                    // They will be fetched properly when visited
                    const minimalKimpay: Partial<Kimpay> = {
                        id: kimpayId,
                        myParticipantId: participantId,
                    };
                    await set(`${KIMPAY_DATA_PREFIX}${kimpayId}`, minimalKimpay);
                }
            }

            // Remove legacy key from IndexedDB
            await del(LEGACY_MY_KIMPAYS);

            console.log("Migration complete.");
            return true;
        } catch (e) {
            console.error("Migration failed", e);
            return false;
        }
    },

    // --- Data Persistence (Consultation) ---

    saveKimpayData: async (id: string, data: Kimpay) => {
        try {
            // Preserve the cached identity unless the caller sets it explicitly
            // ("" clears it).
            await update<Kimpay>(`${KIMPAY_DATA_PREFIX}${id}`, (existing) =>
                data.myParticipantId === undefined && existing?.myParticipantId
                    ? { ...data, myParticipantId: existing.myParticipantId }
                    : data,
            );
        } catch (e) {
            console.error("Failed to save to storage", e);
        }
    },

    getKimpayData: async (id: string): Promise<Kimpay | null> => {
        try {
            return (await get<Kimpay>(`${KIMPAY_DATA_PREFIX}${id}`)) || null;
        } catch (e) {
            console.error("Failed to read from storage", e);
            return null;
        }
    },

    hasKimpayData: async (id: string): Promise<boolean> => {
        try {
            const val = await get(`${KIMPAY_DATA_PREFIX}${id}`);
            return !!val;
        } catch {
            return false;
        }
    },

    // --- User Identity & My Kimpays List ---

    /** Get all Kimpay IDs stored locally */
    getRecentKimpayIds: async (): Promise<string[]> => {
        try {
            const allKeys = await keys();
            return allKeys
                .filter((key): key is string => 
                    typeof key === "string" && key.startsWith(KIMPAY_DATA_PREFIX)
                )
                .map((key) => key.replace(KIMPAY_DATA_PREFIX, ""))
                .filter(isKimpayId);
        } catch (_e) {
            return [];
        }
    },

    /** Get the current user's participant ID for a Kimpay */
    getMyParticipantId: async (kimpayId: string): Promise<string | null> => {
        try {
            const kimpay = await get<Kimpay>(`${KIMPAY_DATA_PREFIX}${kimpayId}`);
            return kimpay?.myParticipantId || null;
        } catch (_e) {
            return null;
        }
    },

    /** Set (or clear, with null) the current user's participant ID for a Kimpay */
    setMyParticipantId: async (kimpayId: string, participantId: string | null) => {
        try {
            // A missing entry is created minimal and populated on first visit.
            await update<Kimpay>(`${KIMPAY_DATA_PREFIX}${kimpayId}`, (kimpay) => ({
                ...(kimpay ?? ({ id: kimpayId } as Kimpay)),
                myParticipantId: participantId ?? "",
            }));
        } catch (e) {
            console.error("Failed to save identity", e);
        }
    },

    /** Remove a Kimpay from local storage (used when leaving a group) */
    removeRecentKimpay: async (kimpayId: string) => {
        try {
            await del(`${KIMPAY_DATA_PREFIX}${kimpayId}`);
            await del(`${OWNER_KEY_PREFIX}${kimpayId}`);
            // Refused actions are only shown in their group: nowhere anymore.
            await update<PendingAction[]>(OFFLINE_QUEUE, (queue = []) =>
                queue.filter((a) => !a.refusedAt || a.kimpayId !== kimpayId),
            );
        } catch (e) {
            console.error("Failed to remove kimpay", e);
        }
    },

    // --- Creator keys ---

    /** Creator key of a group created on this device, until the account owning it is set */
    getOwnerKey: async (kimpayId: string): Promise<string | null> => {
        try {
            return (await get<string>(`${OWNER_KEY_PREFIX}${kimpayId}`)) || null;
        } catch {
            return null;
        }
    },

    setOwnerKey: async (kimpayId: string, key: string) => {
        try {
            await set(`${OWNER_KEY_PREFIX}${kimpayId}`, key);
        } catch (e) {
            console.error("Failed to save the creator key", e);
        }
    },

    removeOwnerKey: async (kimpayId: string) => {
        try {
            await del(`${OWNER_KEY_PREFIX}${kimpayId}`);
        } catch (e) {
            console.error("Failed to remove the creator key", e);
        }
    },

    // --- Action Queue (Offline Ops) ---

    // Queue writes use `update` (read + write in one IndexedDB transaction) so
    // concurrent calls cannot overwrite each other.
    // Throws when the action cannot be stored: the caller must not report a
    // write as saved when it is lost.
    savePendingAction: async (action: PendingAction) => {
        await update<PendingAction[]>(OFFLINE_QUEUE, (queue = []) => [...queue, action]);
    },

    updatePendingAction: async (actionId: string, changes: Partial<PendingAction>) => {
        try {
            await update<PendingAction[]>(OFFLINE_QUEUE, (queue = []) =>
                queue.map((a) => (a.id === actionId ? { ...a, ...changes } : a)),
            );
        } catch (e) {
            console.error("Failed to update pending action", e);
        }
    },

    /**
     * Refused actions, to replay after all: as if never tried, in their
     * original place in the queue. Throws when it cannot be stored.
     */
    requeueActions: async (actionIds: readonly string[]) => {
        await update<PendingAction[]>(OFFLINE_QUEUE, (queue = []) =>
            queue.map((a) => {
                if (!actionIds.includes(a.id)) return a;
                const { attempts: _attempts, retryAt: _retryAt, refusedAt: _refusedAt, ...action } = a;
                return action;
            }),
        );
    },

    /** Every action not done yet, in order: waiting, or refused (`refusedAt`). */
    getPendingActions: async (): Promise<PendingAction[]> => {
        try {
            return (await get<PendingAction[]>(OFFLINE_QUEUE)) || [];
        } catch (_) {
            return [];
        }
    },

    removePendingAction: async (actionId: string) => {
        try {
            await update<PendingAction[]>(OFFLINE_QUEUE, (queue = []) =>
                queue.filter((a) => a.id !== actionId),
            );
        } catch (e) {
            console.error("Failed to remove pending action", e);
        }
    },

    clearQueue: async () => {
        await del(OFFLINE_QUEUE);
    },
};
