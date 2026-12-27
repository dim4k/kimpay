import type { PendingAction } from "#lib/services/storage.js";
import type { Expense } from "#lib/types.js";
import { DEFAULT_CURRENCY } from "#lib/services/currency.js";

/** The record an action creates or changes. */
export function targetOf(action: Pick<PendingAction, "id" | "type" | "kimpayId" | "payload">): string {
    if (action.type.startsWith("CREATE_")) return action.id;
    return action.type.endsWith("_KIMPAY") ? action.kimpayId : String(action.payload.id ?? "");
}

type Dependent = Pick<PendingAction, "id" | "type" | "kimpayId" | "payload">;

/**
 * Whether `later` needs `earlier` to be done first: the same record, or one
 * that `earlier` creates (the group, a member paying). When in doubt, it does.
 */
export function dependsOn(later: Dependent, earlier: Dependent): boolean {
    if (later.kimpayId !== earlier.kimpayId) return false;
    if (earlier.type === "CREATE_KIMPAY" || later.type === "DELETE_KIMPAY" || later.type === "DELETE_PARTICIPANT") {
        return true;
    }
    const target = targetOf(earlier);
    if (targetOf(later) === target) return true;
    return earlier.type.startsWith("CREATE_") && JSON.stringify(later.payload).includes(`"${target}"`);
}

/** An action and those tied to it, either way: retried together. */
export function relatedActions(actions: readonly PendingAction[], id: string): PendingAction[] {
    const related = actions.filter((a) => a.id === id);
    for (const known of related) {
        for (const a of actions) {
            if (!related.includes(a) && (dependsOn(a, known) || dependsOn(known, a))) related.push(a);
        }
    }
    return related;
}

/**
 * Whether the server refusing this action leaves something typed to keep. A
 * deletion refused loses nothing: what it was about comes back in the list.
 */
export function holdsData(action: PendingAction): boolean {
    return !action.type.startsWith("DELETE_");
}

/** A refused action, as its line in the expense list says it. */
export interface RefusedItem {
    /** Id of the action (to retry or drop it) */
    id: string;
    /** "Not saved": an expense, something else (a payment, a member...), or a change */
    status: "refused.expense" | "refused.other" | "refused.change";
    /** Its description or name ("" for a reimbursement, named by the app) */
    name: string;
    reimbursement: boolean;
    amount: number | null;
    currency: string;
    icon: string | undefined;
}

/** Name and amount of a refused action; `expense` is the one it changes, when it still exists. */
export function describeAction(action: PendingAction, expense?: Expense): RefusedItem {
    const p = action.payload as Partial<Expense> & { name?: string };
    const isExpense = action.type.endsWith("_EXPENSE");
    const reimbursement = isExpense && !!(p.is_reimbursement ?? expense?.is_reimbursement);
    return {
        id: action.id,
        status: !action.type.startsWith("CREATE_") ? "refused.change" : isExpense && !reimbursement ? "refused.expense" : "refused.other",
        name: (isExpense ? p.description ?? expense?.description : p.name) ?? "",
        reimbursement,
        amount: isExpense ? p.amount ?? expense?.amount ?? null : null,
        currency: p.currency || expense?.currency || DEFAULT_CURRENCY,
        icon: p.icon ?? expense?.icon,
    };
}

/** The refused actions of a group, one line per record (a change to an expense not saved either goes with it). */
export function refusedItems(actions: readonly PendingAction[], kimpayId: string, expenses: readonly Expense[]): RefusedItem[] {
    const refused = actions.filter((a) => a.refusedAt && a.kimpayId === kimpayId);
    const created = new Set(refused.filter((a) => a.type.startsWith("CREATE_")).map((a) => a.id));
    return refused
        .filter((a) => a.type.startsWith("CREATE_") || !created.has(targetOf(a)))
        .map((a) => describeAction(a, expenses.find((e) => e.id === targetOf(a))));
}
