import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { pb } from "#lib/pocketbase.js";
import { storageService } from "#lib/services/storage.js";
import { offlineStore, QUEUED } from "#lib/stores/offline.svelte.js";
import { recentsStore } from "#lib/stores/recents.svelte.js";
import { participantService } from "#lib/services/participant.js";
import { kimpayService } from "#lib/services/kimpay.js";
import {
    type Kimpay,
    type Expense,
    type Participant,
    asExpense,
    asParticipant,
} from "#lib/types.js";
import { awaitingRate, calculateBalances, calculateDebts, totalSpent, type Transaction } from "#lib/balance.js";
import { getExchangeRates, lastKnownRates, rateBetween, DEFAULT_CURRENCY } from "#lib/services/currency.js";
import { refusedItems, targetOf } from "#lib/stores/queue.js";
import { objectToFormData } from "#lib/utils/formData.js";
import { generatePocketBaseId } from "#lib/utils/id.js";
import { groupAvatarLooks } from "#lib/utils/avatar.js";

/**
 * The `/k/[id]` layout provides its ActiveKimpay to every page and component
 * below it: `const ctx = getActiveKimpayContext(); ctx.value`.
 * (`value` is a getter: the instance changes when navigating between Kimpays.)
 */
export const [getActiveKimpayContext, setActiveKimpayContext] =
    createContext<{ readonly value: ActiveKimpay }>();

/** Whether a change reached the server, or waits on this device to be sent. */
export type SaveResult = "saved" | "queued";

export class ActiveKimpay {
    id: string;

    // Raw State
    kimpay = $state<Kimpay | null>(null);
    expenses = $state<Expense[]>([]);
    participants = $state<Participant[]>([]);
    loading = $state(true);
    /**
     * Why the group cannot be shown: `not_found` when it does not exist (a
     * wrong link, or deleted), `network` when it could not be loaded and no
     * copy is kept on this device.
     */
    error = $state<'not_found' | 'network' | null>(null);
    /** The last ones known on this device, until today's are loaded. */
    exchangeRates = $state<Record<string, number>>(lastKnownRates() ?? {});
    private ratesLoading = $state(true);

    // Store unsubscribe functions for cleanup
    private unsubscribeFns: Array<() => void> = [];
    // Debounce timer for coalescing realtime-triggered refetches
    private refetchTimer: ReturnType<typeof setTimeout> | null = null;
    private destroyed = false;
    // Only the latest fetch may apply its result (responses can arrive out of order).
    private fetchSeq = 0;
    // IDs created locally that the server has not returned yet (request in
    // flight or queued offline). They are kept across refetches until the
    // server knows them. IDs are generated client-side, so no remapping.
    // Bookkeeping only (never rendered), hence a plain Set.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    private pendingIds = new Set<string>();
    // Created offline and not sent yet (or refused): the server does not know
    // it (a 404 then means "not yet", not "gone").
    private get createdOffline() {
        return [...offlineStore.pending, ...offlineStore.refused].some(
            (a) => a.type === "CREATE_KIMPAY" && a.kimpayId === this.id,
        );
    }

    /** Expenses added or changed here that wait to be sent. */
    waitingIds = $derived(
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt, never mutated
        new Set(offlineStore.pending.filter((a) => a.kimpayId === this.id && a.type.endsWith("_EXPENSE")).map(targetOf)),
    );

    /**
     * What the server refused, with its name and amount: the user retries or
     * drops it. Not in `expenses`, so in no total nor balance.
     */
    refused = $derived.by(() => refusedItems(offlineStore.refused, this.id, this.expenses));

    // Derived State

    // Calculate balances for each participant (Positive = is owed, Negative = owes).
    // Converted to the Kimpay's currency, sharing the single source of truth
    // used to derive the settlement transactions below.
    balances = $derived.by(() =>
        calculateBalances(
            this.expenses,
            this.participants,
            this.kimpay?.currency ?? DEFAULT_CURRENCY,
            this.exchangeRates,
        ),
    );

    /**
     * Expenses in a currency whose rate is unknown: in no total nor balance
     * until it is. None while the rates are loading.
     */
    awaitingRate = $derived(
        this.ratesLoading ? [] : awaitingRate(this.expenses, this.kimpay?.currency ?? DEFAULT_CURRENCY, this.exchangeRates),
    );

    // Net spending of the group (expenses minus money received), converted
    // to the Kimpay's currency so groups mixing currencies show a correct total.
    totalAmount = $derived(
        totalSpent(
            this.expenses,
            this.kimpay?.currency ?? DEFAULT_CURRENCY,
            this.exchangeRates,
        ),
    );

    // Transactions calculated with multi-currency support
    transactions = $derived<Transaction[]>(
        calculateDebts(
            this.expenses,
            this.participants,
            this.kimpay?.currency ?? DEFAULT_CURRENCY,
            this.exchangeRates,
        ),
    );

    myParticipantId = $state<string | null>(null);

    /**
     * Expenses already seen on this device: those of the cached copy when the
     * group was opened (what I saw on my last visit), plus the ones added here.
     * null on a first visit, where nothing counts as new.
     */
    seenIds = $state<SvelteSet<string> | null>(null);

    /** Participants by id, for lookups in lists (balance, exports...). */
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt, never mutated
    participantsById = $derived(new Map(this.participants.map((p) => [p.id, p])));

    /** Initials and colors of the members, told apart (see Avatar). */
    avatarLooks = $derived(groupAvatarLooks(this.participants));

    myBalance = $derived.by(() => {
        const myId = this.myParticipantId;
        if (!myId || this.balances[myId] === undefined) return 0;
        return this.balances[myId];
    });

    constructor(kimpayId: string) {
        this.id = kimpayId;
        this.init();
    }

    async init() {
        this.loading = true;

        // Items created offline (still in the queue) must survive refetches.
        await offlineStore.loadQueue();
        for (const action of [...offlineStore.pending, ...offlineStore.refused]) {
            if (action.kimpayId !== this.id) continue;
            if (action.type === "CREATE_KIMPAY") {
                // The whole group was created offline (see kimpayService).
                const { creator, participants } = action.payload as {
                    creator?: { id: string };
                    participants?: { id: string }[];
                };
                for (const p of [creator, ...(participants ?? [])]) {
                    if (p) this.pendingIds.add(p.id);
                }
            }
        }

        // 1. Cache-First: Load from local storage immediately
        const cached = await storageService.getKimpayData(this.id);
        if (this.destroyed) return;
        this.myParticipantId = cached?.myParticipantId || null;
        // A cache entry may only hold the identity (no data fetched yet).
        if (cached?.expand) {
            this.seenIds = new SvelteSet((cached.expand.expenses_via_kimpay ?? []).map((e) => e.id));
            this.applyData(cached);
            this.loading = false; // Show cached data immediately
        }
        this.showQueued();

        // 2. Realtime first, so no change between the fetch and the
        // subscription can be missed.
        this.subscribe();
        this.watchConnectivity();

        // 3. Network: Fetch fresh data
        await this.refetch();

        // 4. Fetch exchange rates (non-blocking for multi-currency balance)
        this.loadRates();
    }

    private async loadRates() {
        try {
            this.exchangeRates = await getExchangeRates();
        } catch (err) {
            console.warn("Failed to fetch exchange rates", err);
        } finally {
            this.ratesLoading = false;
        }
    }

    /**
     * The creations waiting in the queue are in the lists: one refused, then
     * retried, comes back there.
     */
    private showQueued() {
        for (const action of offlineStore.pending) {
            if (action.kimpayId !== this.id) continue;
            if (action.type !== "CREATE_EXPENSE" && action.type !== "CREATE_PARTICIPANT") continue;
            this.pendingIds.add(action.id);
            const { id } = action;
            // eslint-disable-next-line svelte/prefer-svelte-reactivity -- formatted at once
            const queuedAt = new Date(action.timestamp).toISOString();
            if (action.type === "CREATE_PARTICIPANT") {
                if (this.participants.some((p) => p.id === id)) continue;
                this.participants = [...this.participants, this.localParticipant(id, action.payload as Partial<Participant>, queuedAt)];
            } else if (!this.expenses.some((e) => e.id === id)) {
                // Its photos are files here, not names yet.
                const { photos: _photos, ...data } = action.payload as Partial<Expense>;
                this.expenses = [this.localExpense(id, data, queuedAt), ...this.expenses];
            }
        }
    }

    /** The creations refused are out of the lists (see `refused`). */
    private hideRefused() {
        const ids = this.refusedIds();
        if (ids.size === 0) return;
        for (const id of ids) this.pendingIds.delete(id);
        this.expenses = this.expenses.filter((e) => !ids.has(e.id));
        this.participants = this.participants.filter((p) => !ids.has(p.id));
        this.persist();
    }

    private refusedIds(): Set<string> {
        const creations = offlineStore.refused.filter(
            (a) => a.kimpayId === this.id && (a.type === "CREATE_EXPENSE" || a.type === "CREATE_PARTICIPANT"),
        );
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local lookup
        return new Set(creations.map((a) => a.id));
    }

    /** An expense as shown until the server returns it. */
    private localExpense(id: string, data: Partial<Expense>, created: string): Expense {
        return {
            ...data,
            id,
            kimpay: this.id,
            created,
            updated: created,
            collectionId: "expenses",
            collectionName: "expenses",
            expand: {
                payer: this.participants.find((p) => p.id === data.payer),
                involved: this.participants.filter((p) => data.involved?.includes(p.id)),
            },
        } as Expense;
    }

    /** A member as shown until the server returns them. */
    private localParticipant(id: string, data: Partial<Participant>, created: string): Participant {
        return {
            ...data,
            id,
            kimpay: this.id,
            created,
            updated: created,
            collectionId: "participants",
            collectionName: "participants",
        } as Participant;
    }

    /** `fresh`: from the server, not from the copy kept here. */
    private applyData(data: Kimpay, fresh = false) {
        let all = data.expand?.expenses_via_kimpay ?? [];
        let participants = data.expand?.participants_via_kimpay ?? [];
        const refused = this.refusedIds();
        if (refused.size > 0) {
            if (fresh) {
                // Refused, yet there: created after all, nothing to retry.
                for (const { id } of [...all, ...participants]) {
                    if (refused.has(id)) offlineStore.markDone(id);
                }
            } else {
                // The copy may date from before the refusal.
                all = all.filter((e) => !refused.has(e.id));
                participants = participants.filter((p) => !refused.has(p.id));
            }
        }
        // Payer and involved participants, resolved here rather than
        // expanded by the server for every expense.
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local lookup
        const byId = new Map(participants.map((p) => [p.id, p]));
        const expenses = all.map((e) => {
            const payer = byId.get(e.payer);
            const involved = (e.involved ?? []).flatMap((id) => byId.get(id) ?? []);
            return { ...e, expand: { ...(payer && { payer }), involved } };
        });

        // Pending items the server now returns are confirmed.
        for (const item of [...expenses, ...participants]) {
            this.pendingIds.delete(item.id);
        }
        const pending = <T extends { id: string }>(list: T[]) =>
            list.filter((item) => this.pendingIds.has(item.id));

        this.kimpay = data;
        this.expenses = [...pending(this.expenses), ...expenses];
        this.participants = [...participants, ...pending(this.participants)];
    }

    private async subscribe() {
        try {
            // Single-record subscription (uses the kimpays ViewRule, which stays
            // public-by-UUID). A server hook "touches" the parent Kimpay whenever
            // an expense or participant changes, so this one event covers the
            // whole group without an open listRule on the child collections.
            const unsubKimpay = await pb
                .collection("kimpays")
                .subscribe(this.id, (e) => {
                    if (e.action === "update") {
                        // Coalesce bursts of child changes into a single refetch.
                        this.scheduleRefetch();
                    } else if (e.action === "delete") {
                        this.error = "not_found";
                        this.kimpay = null;
                    }
                });

            // PocketBase does not replay events missed while the realtime
            // connection was down: resync on every (re)connection.
            const unsubConnect = await pb.realtime.subscribe("PB_CONNECT", () =>
                this.scheduleRefetch(),
            );

            const unsubs = [unsubKimpay, unsubConnect];
            if (this.destroyed) unsubs.forEach((fn) => fn());
            else this.unsubscribeFns.push(...unsubs);
        } catch (e) {
            console.warn("Realtime subscription failed", e);
        }
    }

    /**
     * Browsers suspend background tabs/PWAs (and their realtime connection):
     * resync when the app comes back to the foreground or back online.
     */
    private watchConnectivity() {
        if (typeof window === "undefined") return;
        const onVisible = () => {
            if (document.visibilityState === "visible") this.scheduleRefetch();
        };
        const onOnline = () => this.scheduleRefetch();
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("online", onOnline);
        // Also after the offline queue has been replayed. What the server
        // refused leaves the lists, for its own line (see `refused`).
        const unsubSynced = offlineStore.onSynced(() => {
            this.hideRefused();
            this.scheduleRefetch();
            this.loadRates();
        });
        this.unsubscribeFns.push(
            () => document.removeEventListener("visibilitychange", onVisible),
            () => window.removeEventListener("online", onOnline),
            unsubSynced,
        );
    }

    private scheduleRefetch() {
        if (this.destroyed) return;
        if (this.refetchTimer) clearTimeout(this.refetchTimer);
        this.refetchTimer = setTimeout(() => {
            this.refetchTimer = null;
            this.refetch();
        }, 300);
    }

    /** Load the group again (also the "Retry" of a group that could not be loaded). */
    async refetch() {
        if (this.destroyed) return;
        if (offlineStore.isOffline) {
            if (!this.kimpay) this.error = "network";
            this.loading = false;
            return;
        }
        const seq = ++this.fetchSeq;
        try {
            const fresh = await kimpayService.getWithData(this.id);
            if (this.destroyed || seq !== this.fetchSeq) return;

            this.applyData(fresh, true);
            this.error = null;
            this.persist();

            recentsStore.addRecentKimpay({
                id: fresh.id,
                name: fresh.name,
                created_by: fresh.created_by,
                updated: fresh.updated,
                ...(fresh.icon && { icon: fresh.icon }),
            });
        } catch (e) {
            if (this.destroyed || seq !== this.fetchSeq) return;
            console.error("Failed to load kimpay", e);
            if ((e as { status?: number }).status === 404 && !this.createdOffline) {
                // Gone (deleted, or a wrong link): the copy kept here is stale.
                this.error = "not_found";
                this.kimpay = null;
                this.expenses = [];
                this.participants = [];
            } else if (!this.kimpay) {
                this.error = "network";
            }
        } finally {
            if (seq === this.fetchSeq) this.loading = false;
        }
    }

    // Persist current state to local storage
    private persist() {
        if (!this.kimpay) return;
        storageService.saveKimpayData(this.id, {
            ...$state.snapshot(this.kimpay),
            // Always written explicitly ("" = none), so a stale identity held
            // in `kimpay` can never overwrite the current one.
            myParticipantId: this.myParticipantId ?? "",
            expand: {
                expenses_via_kimpay: $state.snapshot(this.expenses),
                participants_via_kimpay: $state.snapshot(this.participants),
            },
        });
    }

    /** Select (or clear) the current device's identity in this Kimpay. */
    async setMyParticipant(participantId: string | null) {
        this.myParticipantId = participantId;
        await storageService.setMyParticipantId(this.id, participantId);
    }

    /** Seen on this visit: no longer marked new (the next visit starts from the cache). */
    markSeen(ids: Iterable<string>) {
        for (const id of ids) this.seenIds?.add(id);
    }

    // Asked once per member and per visit (it may be refused: a name linked
    // to my account, while logged out).
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered
    private joinAsked = new Set<string>();

    /**
     * This device uses its name in the group: the others see it joined on
     * the Members tab. Best effort, never in the way (called by the layout
     * once the group and the identity are known).
     */
    markJoined() {
        const me = this.participants.find((p) => p.id === this.myParticipantId);
        if (!me || me.joined || me.user || this.pendingIds.has(me.id) || offlineStore.isOffline) return;
        if (this.joinAsked.has(me.id)) return;
        this.joinAsked.add(me.id);
        this.participants = this.participants.map((p) => (p.id === me.id ? { ...p, joined: true } : p));
        pb.collection("participants")
            .update(me.id, { joined: true }, { requestKey: null })
            .catch((e) => console.warn("Could not mark the member as joined", e));
    }

    // --- Actions ---

    async addExpense(expense: Partial<Expense>, photos: File[] = []): Promise<SaveResult> {
        // Who added it: on their other devices, it is not news.
        const me = this.participants.find((p) => p.id === this.myParticipantId);
        const data = { ...expense, ...(me && { created_by: me.id }) };

        // 1. Optimistic update. The ID is generated client-side and sent to
        // the server, so the optimistic item never needs remapping.
        const id = generatePocketBaseId();
        this.pendingIds.add(id);
        this.seenIds?.add(id);
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        this.expenses = [this.localExpense(id, data, new Date().toISOString()), ...this.expenses];
        this.persist();

        // 2. Online, or queued, with its photos (offline, none can be added,
        // but the network may go once they are).
        try {
            const record = await offlineStore.write(
                () => {
                    const formData = objectToFormData({ ...data, id, kimpay: this.id });
                    photos.forEach((photo) => formData.append("photos", photo));
                    // Create and immediately fetch with expand for complete data
                    return pb.collection("expenses").create(formData, {
                        expand: "payer,involved",
                    });
                },
                {
                    type: "CREATE_EXPENSE",
                    payload: { ...data, kimpay: this.id, ...(photos.length > 0 && { photos }) },
                    kimpayId: this.id,
                    id,
                    upload: photos.length > 0,
                },
            );
            if (record === QUEUED) return "queued";

            this.pendingIds.delete(id);
            this.expenses = this.expenses.map((e) =>
                e.id === id ? asExpense(record) : e,
            );
            this.persist();
            return "saved";
        } catch (e) {
            console.error("Failed to create expense", e);
            // Rollback
            this.pendingIds.delete(id);
            this.expenses = this.expenses.filter((e) => e.id !== id);
            this.persist();
            throw e;
        }
    }

    async updateExpense(
        expenseId: string,
        data: Partial<Expense>,
        newPhotos: File[] = [],
        deletedPhotos: string[] = [],
    ): Promise<SaveResult> {
        // 1. Optimistic Update
        const originalExpense = this.expenses.find((e) => e.id === expenseId);
        if (!originalExpense) throw new Error("Expense not found");

        const updatedExpense = {
            ...originalExpense,
            ...data,
            // eslint-disable-next-line svelte/prefer-svelte-reactivity
            updated: new Date().toISOString(),
        };

        this.expenses = this.expenses.map((e) =>
            e.id === expenseId ? updatedExpense : e,
        );
        this.persist();

        // 2. Online, or queued (new photos are not stored offline)
        try {
            const record = await offlineStore.write(
                () => {
                    const formData = objectToFormData(data);
                    newPhotos.forEach((photo) => formData.append("photos", photo));
                    deletedPhotos.forEach((photo) => {
                        formData.append("photos-", photo);
                    });
                    return pb.collection("expenses").update(expenseId, formData, {
                        expand: "payer,involved",
                    });
                },
                newPhotos.length > 0
                    ? null
                    : {
                          type: "UPDATE_EXPENSE",
                          payload: { id: expenseId, ...data, deletedPhotos },
                          kimpayId: this.id,
                      },
            );
            if (record === QUEUED) return "queued";

            this.expenses = this.expenses.map((e) =>
                e.id === expenseId ? asExpense(record) : e,
            );
            this.persist();
            return "saved";
        } catch (e) {
            console.error("Failed to update expense", e);
            // Rollback
            this.expenses = this.expenses.map((e) =>
                e.id === expenseId ? originalExpense : e,
            );
            this.persist();
            throw e;
        }
    }

    /** A refused action (see `refused`), sent again: back in the list meanwhile. */
    async retryRefused(actionId: string) {
        await offlineStore.retryRefused(actionId);
        this.showQueued();
        this.persist();
        await offlineStore.processPendingQueue();
    }

    /** A refused action, given up: nothing is left of it. */
    async dropRefused(actionId: string) {
        await offlineStore.dropRefused(actionId);
        // The group itself, or a change shown until now.
        this.scheduleRefetch();
    }

    async deleteExpense(expenseId: string) {
        const previousExpenses = this.expenses;
        this.expenses = this.expenses.filter((e) => e.id !== expenseId);
        this.persist();

        try {
            await offlineStore.write(
                () => pb.collection("expenses").delete(expenseId),
                { type: "DELETE_EXPENSE", payload: { id: expenseId }, kimpayId: this.id },
            );
        } catch (e) {
            console.error("Failed to delete expense", e);
            this.expenses = previousExpenses;
            this.persist();
            throw e;
        }
    }

    async addParticipant(name: string) {
        // 1. Optimistic (client-generated ID, see addExpense)
        const id = generatePocketBaseId();
        this.pendingIds.add(id);
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const optimisticParticipant = this.localParticipant(id, { name }, new Date().toISOString());

        this.participants = [...this.participants, optimisticParticipant];
        this.persist();

        // 2. Online, or queued
        try {
            const record = await offlineStore.write(
                () => pb.collection("participants").create({ id, name, kimpay: this.id }),
                {
                    type: "CREATE_PARTICIPANT",
                    payload: { id, name, kimpay: this.id },
                    kimpayId: this.id,
                    id,
                },
            );
            if (record === QUEUED) return optimisticParticipant;

            this.pendingIds.delete(id);
            this.participants = this.participants.map((p) =>
                p.id === id ? asParticipant(record) : p,
            );
            this.persist();
            return asParticipant(record);
        } catch (e) {
            console.error("Failed to add participant", e);
            this.pendingIds.delete(id);
            this.participants = this.participants.filter((p) => p.id !== id);
            this.persist();
            throw e;
        }
    }

    /** Fix a participant's name (and in the expenses showing it). */
    async renameParticipant(participantId: string, name: string) {
        const previous = { participants: this.participants, expenses: this.expenses };
        const rename = (p: Participant | undefined) => (p?.id === participantId ? { ...p, name } : p);
        this.participants = this.participants.map((p) => rename(p)!);
        this.expenses = this.expenses.map((e) =>
            e.expand
                ? {
                      ...e,
                      expand: {
                          ...e.expand,
                          ...(e.expand.payer && { payer: rename(e.expand.payer)! }),
                          ...(e.expand.involved && { involved: e.expand.involved.map((p) => rename(p)!) }),
                      },
                  }
                : e,
        );
        this.persist();

        try {
            await offlineStore.write(
                () => pb.collection("participants").update(participantId, { name }),
                {
                    type: "UPDATE_PARTICIPANT",
                    payload: { id: participantId, name },
                    kimpayId: this.id,
                },
            );
        } catch (e) {
            this.participants = previous.participants;
            this.expenses = previous.expenses;
            this.persist();
            throw e;
        }
    }

    /**
     * The same person added twice: `from` merges into `into` (see the merge
     * route). Online only; this device follows if it was `from`.
     */
    async mergeParticipant(from: string, into: string) {
        await kimpayService.mergeParticipants(this.id, from, into);
        if (this.myParticipantId === from) await this.setMyParticipant(into);
        await this.refetch();
    }

    /**
     * What a member counts for in new expenses: still taking part, and with
     * how many shares. Anyone in the group sets it, for anyone. Online only.
     */
    async setMemberDefaults(participantId: string, changes: { inactive?: boolean; default_shares?: number }) {
        const previous = this.participants;
        this.participants = this.participants.map((p) => (p.id === participantId ? { ...p, ...changes } : p));
        try {
            await kimpayService.setMemberDefaults(this.id, participantId, changes);
            this.persist();
        } catch (e) {
            this.participants = previous;
            throw e;
        }
    }

    /**
     * A payment between two members (all of a suggested one, or part of it),
     * recorded as a reimbursement in the transaction's currency. Queued when
     * offline, like any expense.
     */
    async recordReimbursement(tx: Transaction, description: string, amount: number, date: string): Promise<SaveResult> {
        return this.addExpense({
            payer: tx.from,
            involved: [tx.to],
            amount,
            currency: tx.currency,
            description,
            is_reimbursement: true,
            date,
        });
    }

    /**
     * Today's rate from the group currency to `to` (1 = rate), null when
     * unknown (rates not loaded).
     */
    currencyRate(to: string): number | null {
        return rateBetween(this.kimpay?.currency || DEFAULT_CURRENCY, to, this.exchangeRates) || null;
    }

    /** New group currency, the expenses converted at today's rate. Online only. */
    async changeCurrency(to: string) {
        const rate = this.currencyRate(to);
        if (rate === null && this.expenses.some((e) => (e.currency || DEFAULT_CURRENCY) !== to)) {
            throw new Error("Exchange rate unavailable");
        }
        await kimpayService.changeCurrency(this.id, to, rate ?? 1);
        await this.refetch();
    }

    async updateKimpay(name: string, icon: string) {
        if (!this.kimpay) return;
        const previous = { ...this.kimpay };
        this.kimpay = { ...this.kimpay, name, icon };
        this.persist();

        // Update recentsStore for immediate sync to homepage
        recentsStore.updateRecentKimpay({ id: this.id, name, icon });

        try {
            await offlineStore.write(
                () => pb.collection("kimpays").update(this.id, { name, icon }),
                { type: "UPDATE_KIMPAY", payload: { name, icon }, kimpayId: this.id },
            );
        } catch (e) {
            this.kimpay = previous;
            this.persist();
            // Revert recentsStore update
            const revert: { id: string; name: string; icon?: string } = {
                id: this.id,
                name: previous.name,
            };
            if (previous.icon) revert.icon = previous.icon;
            recentsStore.updateRecentKimpay(revert);
            throw e;
        }
    }

    async deleteKimpay() {
        await offlineStore.write(
            () => pb.collection("kimpays").delete(this.id),
            { type: "DELETE_KIMPAY", payload: {}, kimpayId: this.id },
        );
    }

    async deleteParticipant(participantId: string) {
        const previous = this.participants;
        this.participants = this.participants.filter(
            (p) => p.id !== participantId,
        );
        this.persist();

        try {
            await offlineStore.write(
                () => pb.collection("participants").delete(participantId),
                {
                    type: "DELETE_PARTICIPANT",
                    payload: { id: participantId },
                    kimpayId: this.id,
                },
            );
        } catch (e) {
            this.participants = previous;
            this.persist();
            throw e;
        }
    }

    /** Set the payment handles (PayPal.me, Revolut.me) of the current identity. */
    async updateMyPaymentHandles(handles: { paypal: string; revolut: string }) {
        const myId = this.myParticipantId;
        if (!myId) return;

        const record = await pb.collection("participants").update(myId, handles);
        this.participants = this.participants.map((p) =>
            p.id === myId ? { ...p, ...handles, updated: record.updated } : p,
        );
        this.persist();
    }

    /**
     * Create (new token) or disable ("") the read-only summary link.
     * Online only: the link is useless until the server knows the token.
     */
    async setReadonlyToken(token: string) {
        if (!this.kimpay) return;
        await pb.collection("kimpays").update(this.id, { readonly_token: token });
        this.kimpay = { ...this.kimpay, readonly_token: token };
        this.persist();
    }

    async updateMyAvatar(file: File) {
        const myId = this.myParticipantId;
        if (!myId) return;

        const updated = await participantService.updateAvatar(myId, file);

        // Optimistically update the participant in-memory so the navbar (and any
        // other consumer of `participants`) reflects the new avatar immediately.
        this.participants = this.participants.map((p) =>
            p.id === myId ? { ...p, avatar: updated.avatar ?? "" } : p,
        );
        this.persist();
    }

    destroy() {
        this.destroyed = true;
        if (this.refetchTimer) {
            clearTimeout(this.refetchTimer);
            this.refetchTimer = null;
        }
        this.unsubscribeFns.forEach((fn) => fn());
        this.unsubscribeFns = [];
        // The activeKimpayGlobal instance reference is managed by the Kimpay
        // layout (set on creation, reset on unmount).
    }
}
