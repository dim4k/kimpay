import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingAction } from "../../src/lib/services/storage";

// --- Mocks -------------------------------------------------------------------

const mockStore: Record<string, unknown> = {};

vi.mock("idb-keyval", () => ({
    get: vi.fn((key: string) => Promise.resolve(mockStore[key])),
    set: vi.fn((key: string, value: unknown) => {
        mockStore[key] = value;
        return Promise.resolve();
    }),
    update: vi.fn((key: string, updater: (old: unknown) => unknown) => {
        mockStore[key] = updater(mockStore[key]);
        return Promise.resolve();
    }),
    del: vi.fn((key: string) => {
        delete mockStore[key];
        return Promise.resolve();
    }),
    keys: vi.fn(() => Promise.resolve(Object.keys(mockStore))),
}));

const GROUP = "kimpay000000001";
const base = { created: "", updated: "", collectionId: "", collectionName: "" };
const people = ["participant0001", "participant0002"].map((id) => ({ ...base, id, name: id, kimpay: GROUP }));
const group = {
    ...base,
    id: GROUP,
    name: "Trip",
    currency: "EUR",
    created_by: "participant0001",
    expand: { expenses_via_kimpay: [] as unknown[], participants_via_kimpay: people },
};

const collection = {
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getOne: vi.fn(),
    subscribe: vi.fn(() => Promise.resolve(() => {})),
};
const pb = {
    collection: vi.fn(() => collection),
    send: vi.fn(),
    realtime: { subscribe: vi.fn(() => Promise.resolve(() => {})) },
    authStore: { isValid: false, record: null, onChange: vi.fn() },
    health: { check: vi.fn() },
};
vi.mock("#lib/pocketbase.js", () => ({ pb }));
vi.mock("#lib/stores/toasts.svelte.js", () => ({ toasts: { error: vi.fn(), success: vi.fn() } }));
vi.mock("#lib/stores/recents.svelte.js", () => ({ recentsStore: { addRecentKimpay: vi.fn() } }));
vi.mock("#lib/services/kimpay.js", () => ({ kimpayService: { getWithData: vi.fn(() => Promise.resolve(group)) } }));
vi.mock("#lib/services/participant.js", () => ({ participantService: {} }));

const { offlineStore } = await import("../../src/lib/stores/offline.svelte");
const { ActiveKimpay } = await import("../../src/lib/stores/activeKimpay.svelte");
const { STORAGE_KEYS } = await import("../../src/lib/constants");

// --- Helpers -----------------------------------------------------------------

const queue = () => (mockStore[STORAGE_KEYS.OFFLINE_QUEUE] as PendingAction[] | undefined) ?? [];
const typed = { description: "Groceries", amount: 42, currency: "EUR", payer: "participant0001", involved: people.map((p) => p.id), date: "2026-12-27", is_reimbursement: false };

async function open() {
    const active = new ActiveKimpay(GROUP);
    await vi.waitFor(() => expect(active.loading).toBe(false));
    active.myParticipantId = "participant0001";
    return active;
}

beforeEach(async () => {
    for (const key in mockStore) delete mockStore[key];
    vi.clearAllMocks();
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    collection.getOne.mockRejectedValue({ status: 404 });
    offlineStore.setOffline(false);
    await offlineStore.processPendingQueue();
});

afterEach(() => {
    offlineStore.setOffline(false);
    vi.unstubAllGlobals();
});

describe("an expense added", () => {
    it("is saved once the server has it, with who added it", async () => {
        const active = await open();
        collection.create.mockImplementation((data: FormData) => Promise.resolve({ ...base, ...typed, id: data.get("id") }));

        expect(await active.addExpense(typed)).toBe("saved");
        expect(active.waitingIds.size).toBe(0);
        expect((collection.create.mock.calls[0]![0] as FormData).get("created_by")).toBe("participant0001");
    });

    it("offline, is shown as waiting on this device, and counts", async () => {
        const active = await open();
        offlineStore.setOffline(true);

        expect(await active.addExpense(typed)).toBe("queued");
        const [added] = active.expenses;
        expect(active.waitingIds.has(added!.id)).toBe(true);
        expect(active.totalAmount).toBe(42);
        // The record will be created under the id shown now.
        expect(queue().map((a) => a.id)).toEqual([added!.id]);
    });

    it("keeps its photos when the network goes as it is sent", async () => {
        const active = await open();
        collection.create.mockRejectedValueOnce({ status: 0 });
        const photo = new File(["x"], "ticket.jpg", { type: "image/jpeg" });

        expect(await active.addExpense(typed, [photo])).toBe("queued");
        expect(queue()[0]!.payload.photos).toHaveLength(1);
    });
});

describe("an expense refused once back online", () => {
    async function refused() {
        const active = await open();
        offlineStore.setOffline(true);
        await active.addExpense(typed);
        const id = active.expenses[0]!.id;
        collection.create.mockRejectedValueOnce({ status: 400 });
        offlineStore.setOffline(false);
        await vi.waitFor(() => expect(active.refused).toHaveLength(1));
        // No window here, hence no listener: what it would do.
        (active as unknown as { hideRefused(): void }).hideRefused();
        return { active, id };
    }

    it("stays there with its name and amount, in no total", async () => {
        const { active, id } = await refused();
        expect(active.refused[0]).toMatchObject({ id, name: "Groceries", amount: 42 });
        expect(active.expenses).toEqual([]);
        expect(active.totalAmount).toBe(0);
    });

    it("is sent again under the same id", async () => {
        const { active, id } = await refused();
        collection.create.mockImplementation((data: FormData) => Promise.resolve({ ...base, ...typed, id: data.get("id") }));

        await active.retryRefused(id);
        expect(active.refused).toEqual([]);
        expect(active.expenses.map((e) => e.id)).toEqual([id]);
        expect((collection.create.mock.calls.at(-1)![0] as FormData).get("id")).toBe(id);
        expect(queue()).toEqual([]);
    });

    it("is gone once dropped", async () => {
        const { active, id } = await refused();
        await active.dropRefused(id);
        expect(active.refused).toEqual([]);
        expect(queue()).toEqual([]);
    });
});
