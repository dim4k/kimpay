import { describe, it, expect } from "vitest";
import type { PendingAction } from "../../src/lib/services/storage";
import type { Expense } from "../../src/lib/types";
import { dependsOn, refusedItems, relatedActions } from "../../src/lib/stores/queue";

const GROUP = "kimpay000000001";

const action = (id: string, type: PendingAction["type"], payload = {}, more: Partial<PendingAction> = {}): PendingAction => ({
    id,
    type,
    payload,
    timestamp: 0,
    kimpayId: GROUP,
    ...more,
});

describe("dependsOn", () => {
    const bob = action("participant0001", "CREATE_PARTICIPANT", { name: "Bob" });

    it("holds what uses a member not created yet", () => {
        expect(dependsOn(action("e1", "CREATE_EXPENSE", { payer: "participant0001" }), bob)).toBe(true);
        expect(dependsOn(action("e1", "CREATE_EXPENSE", { payer: "x", involved: ["participant0001"] }), bob)).toBe(true);
        expect(dependsOn(action("e1", "CREATE_EXPENSE", { payer: "x" }), bob)).toBe(false);
    });

    it("holds everything of a group not created yet, and nothing of another one", () => {
        const group = action(GROUP, "CREATE_KIMPAY");
        expect(dependsOn(action("e1", "CREATE_EXPENSE"), group)).toBe(true);
        expect(dependsOn(action("e1", "CREATE_EXPENSE", {}, { kimpayId: "other" }), group)).toBe(false);
    });

    it("keeps the order of the changes to one expense", () => {
        const create = action("e1", "CREATE_EXPENSE");
        expect(dependsOn(action("a1", "UPDATE_EXPENSE", { id: "e1" }), create)).toBe(true);
        expect(dependsOn(action("a1", "UPDATE_EXPENSE", { id: "e2" }), create)).toBe(false);
    });
});

describe("relatedActions", () => {
    it("takes what an action needs and what needs it", () => {
        const all = [
            action("p1", "CREATE_PARTICIPANT"),
            action("e1", "CREATE_EXPENSE", { payer: "p1" }),
            action("a1", "UPDATE_EXPENSE", { id: "e1" }),
            action("e2", "CREATE_EXPENSE", { payer: "p2" }),
        ];
        expect(relatedActions(all, "e1").map((a) => a.id).sort()).toEqual(["a1", "e1", "p1"]);
    });
});

describe("refusedItems", () => {
    const refusedAt = 1;

    it("gives each its name and amount", () => {
        const kept = { id: "e9", description: "Hotel", amount: 80, currency: "USD" } as Expense;
        const items = refusedItems(
            [
                action("e1", "CREATE_EXPENSE", { description: "Groceries", amount: 42, currency: "EUR" }, { refusedAt }),
                action("r1", "CREATE_EXPENSE", { amount: 5, is_reimbursement: true }, { refusedAt }),
                action("p1", "CREATE_PARTICIPANT", { name: "Bob" }, { refusedAt }),
                action("a9", "UPDATE_EXPENSE", { id: "e9", amount: 90 }, { refusedAt }),
            ],
            GROUP,
            [kept],
        );
        expect(items).toMatchObject([
            { id: "e1", status: "refused.expense", name: "Groceries", amount: 42, currency: "EUR" },
            { id: "r1", status: "refused.other", reimbursement: true, amount: 5 },
            { id: "p1", status: "refused.other", name: "Bob", amount: null },
            { id: "a9", status: "refused.change", name: "Hotel", amount: 90, currency: "USD" },
        ]);
    });

    it("says nothing of what still waits, of another group, nor twice of the same expense", () => {
        const items = refusedItems(
            [
                action("e1", "CREATE_EXPENSE", { description: "A" }, { refusedAt }),
                action("a1", "UPDATE_EXPENSE", { id: "e1" }, { refusedAt }),
                action("e2", "CREATE_EXPENSE", { description: "B" }),
                action("e3", "CREATE_EXPENSE", { description: "C" }, { refusedAt, kimpayId: "other" }),
            ],
            GROUP,
            [],
        );
        expect(items.map((i) => i.id)).toEqual(["e1"]);
    });
});
