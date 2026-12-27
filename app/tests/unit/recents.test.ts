import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Kimpay, Participant } from "../../src/lib/types";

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

const participants = { getFullList: vi.fn() };
const kimpays = {
    getOne: vi.fn(),
    subscribe: vi.fn(() => Promise.resolve(() => {})),
};
const pb = {
    collection: vi.fn((name: string) => (name === "participants" ? participants : kimpays)),
    filter: vi.fn((raw: string) => raw),
    send: vi.fn(),
    authStore: {
        isValid: false,
        record: null as { id: string } | null,
        listeners: [] as ((token: string, record: { id: string } | null) => void)[],
        onChange(fn: (token: string, record: { id: string } | null) => void) {
            this.listeners.push(fn);
        },
        /** Logs `record` in (or out with null), as PocketBase does. */
        save(record: { id: string } | null) {
            this.record = record;
            this.listeners.forEach((fn) => fn("", record));
        },
    },
    health: { check: vi.fn() },
};
vi.mock("#lib/pocketbase.js", () => ({ pb }));

const auth = { user: null as { id: string } | null, ensureSession: vi.fn() };
vi.mock("#lib/stores/auth.svelte.js", () => ({ auth }));
vi.mock("#lib/stores/toasts.svelte.js", () => ({ toasts: { error: vi.fn() } }));

const USER = "user00000000001";

/** A group cached on this device, where my identity is `me`. */
function cacheGroup(id: string, me: Partial<Participant>) {
    const participant = { id: `p${id}`.slice(0, 15), name: "Me", kimpay: id, ...me } as Participant;
    mockStore[`kimpay_data_${id}`] = {
        id,
        name: `Group ${id}`,
        created_by: participant.id,
        myParticipantId: participant.id,
        expand: { participants_via_kimpay: [participant], expenses_via_kimpay: [] },
    } as unknown as Kimpay;
}

// Fresh singletons for each test (they keep state).
async function load() {
    vi.resetModules();
    const { recentsStore } = await import("../../src/lib/stores/recents.svelte");
    const { offlineStore } = await import("../../src/lib/stores/offline.svelte");
    return { recentsStore, offlineStore };
}

const ids = (list: { id: string }[]) => list.map((k) => k.id).sort();

beforeEach(() => {
    for (const key in mockStore) delete mockStore[key];
    pb.authStore.listeners = [];
    pb.authStore.record = null;
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { onLine: true });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    auth.user = { id: USER };
    auth.ensureSession.mockResolvedValue(true);
    participants.getFullList.mockResolvedValue([]);
    kimpays.getOne.mockImplementation((id: string) =>
        Promise.resolve({ id, name: `Group ${id}`, created_by: "" }),
    );
});

afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("recentsStore with an account", () => {
    it("forgets a group left from another device", async () => {
        cacheGroup("kimpayleft00001", { user: USER });
        cacheGroup("kimpaykept00001", { user: USER });
        participants.getFullList.mockResolvedValue([
            { id: "pkimpaykept0000", kimpay: "kimpaykept00001", user: USER },
        ]);
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaykept00001"]);
        expect(mockStore).not.toHaveProperty("kimpay_data_kimpayleft00001");
    });

    it("keeps the groups of an account whose session ran out", async () => {
        // The server reads it as a guest's: an empty list, no error.
        cacheGroup("kimpaykept00001", { user: USER });
        auth.ensureSession.mockImplementation(async () => {
            auth.user = null;
            return false;
        });
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(participants.getFullList).not.toHaveBeenCalled();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaykept00001"]);
    });

    it("forgets nothing when the session ends during the sync", async () => {
        cacheGroup("kimpaykept00001", { user: USER });
        auth.ensureSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaykept00001"]);
    });

    it("takes the account's identity in a group opened here as someone else", async () => {
        cacheGroup("kimpaykept00001", { user: "" });
        participants.getFullList.mockResolvedValue([
            { id: "paccount0000001", kimpay: "kimpaykept00001", user: USER, expand: { kimpay: { id: "kimpaykept00001", name: "Trip" } } },
        ]);
        const { recentsStore } = await load();

        await recentsStore.init();
        expect((mockStore["kimpay_data_kimpaykept00001"] as Kimpay).myParticipantId).toBe("paccount0000001");
    });

    it("lists the latest changed first", async () => {
        const updated: Record<string, string> = { kimpayaaa000001: "2026-01-01 10:00:00.000Z", kimpaybbb000001: "2026-03-01 10:00:00.000Z", kimpayccc000001: "2026-02-01 10:00:00.000Z" };
        Object.keys(updated).forEach((id) => cacheGroup(id, { user: "" }));
        kimpays.getOne.mockImplementation((id: string) => Promise.resolve({ id, name: id, updated: updated[id] }));
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(recentsStore.recentKimpays.map((k) => k.id)).toEqual(["kimpaybbb000001", "kimpayccc000001", "kimpayaaa000001"]);
    });

    it("brings in a group created elsewhere when coming back to the app", async () => {
        const { recentsStore } = await load();
        await recentsStore.init();
        participants.getFullList.mockResolvedValue([
            { id: "paccount0000001", kimpay: "kimpaynew000001", user: USER, expand: { kimpay: { id: "kimpaynew000001", name: "Trip" } } },
        ]);

        await recentsStore.refresh(); // Too soon
        expect(recentsStore.recentKimpays).toEqual([]);
        vi.advanceTimersByTime(15_000);
        await recentsStore.refresh();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaynew000001"]);
    });

    it("keeps groups only opened by link (identity never linked)", async () => {
        cacheGroup("kimpaylink00001", { user: "" });
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaylink00001"]);
    });

    it("keeps groups linked to another account", async () => {
        cacheGroup("kimpayother0001", { user: "user00000000002" });
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpayother0001"]);
    });

    it("keeps everything when the account cannot be read", async () => {
        cacheGroup("kimpayleft00001", { user: USER });
        participants.getFullList.mockRejectedValue({ status: 0 });
        const { recentsStore } = await load();

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpayleft00001"]);
    });

    it("keeps the group being viewed", async () => {
        cacheGroup("kimpayopen00001", { user: USER });
        const { recentsStore } = await load();
        const { activeKimpayGlobal } = await import("../../src/lib/stores/activeKimpayGlobal.svelte");
        activeKimpayGlobal.setInstance({ id: "kimpayopen00001" } as never);

        await recentsStore.init();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpayopen00001"]);
    });
});

describe("recentsStore on login", () => {
    it("brings in the account's groups once loaded (here or in another tab)", async () => {
        auth.user = null;
        const { recentsStore } = await load();
        await recentsStore.init();
        expect(recentsStore.recentKimpays).toEqual([]);

        participants.getFullList.mockResolvedValue([
            { id: "paccount000001", kimpay: "kimpayacct00001", user: USER, expand: { kimpay: { id: "kimpayacct00001", name: "Trip", created_by: "" } } },
        ]);
        auth.user = { id: USER };
        pb.authStore.save({ id: USER });
        await vi.waitFor(() => expect(ids(recentsStore.recentKimpays)).toEqual(["kimpayacct00001"]));
    });

    it("leaves the first load to come do it", async () => {
        const { recentsStore } = await load();
        pb.authStore.save({ id: USER });
        expect(participants.getFullList).not.toHaveBeenCalled();
        expect(recentsStore.loading).toBe(false);
    });

    it("reloads after the running load instead of alongside it", async () => {
        cacheGroup("kimpaykept00001", { user: "" });
        const { recentsStore } = await load();

        const first = recentsStore.init();
        recentsStore.init(true);
        recentsStore.init(true);
        await first;
        await vi.waitFor(() => expect(recentsStore.loading).toBe(false));
        // The first load, then one more (the two asks are merged).
        expect(participants.getFullList).toHaveBeenCalledTimes(2);
    });
});

describe("recentsStore started without the server", () => {
    it("validates and subscribes once back online", async () => {
        auth.user = null;
        cacheGroup("kimpaygone00001", { user: "" });
        cacheGroup("kimpaykept00001", { user: "" });
        kimpays.getOne.mockImplementation((id: string) =>
            id === "kimpaygone00001"
                ? Promise.reject({ status: 404 })
                : Promise.resolve({ id, name: "Renamed", created_by: "" }),
        );
        const { recentsStore, offlineStore } = await load();

        offlineStore.setOffline(true);
        await recentsStore.init();
        expect(kimpays.getOne).not.toHaveBeenCalled();
        expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaygone00001", "kimpaykept00001"]);

        offlineStore.setOffline(false);
        await vi.waitFor(() => expect(ids(recentsStore.recentKimpays)).toEqual(["kimpaykept00001"]));
        expect(recentsStore.recentKimpays[0]!.name).toBe("Renamed");
        expect(kimpays.subscribe).toHaveBeenCalledWith("kimpaykept00001", expect.any(Function));
    });

    it("does not validate again once done", async () => {
        auth.user = null;
        cacheGroup("kimpaykept00001", { user: "" });
        const { recentsStore, offlineStore } = await load();

        await recentsStore.init();
        expect(kimpays.getOne).toHaveBeenCalledTimes(1);

        offlineStore.setOffline(true);
        offlineStore.setOffline(false);
        await vi.advanceTimersByTimeAsync(0);
        expect(kimpays.getOne).toHaveBeenCalledTimes(1);
    });
});
