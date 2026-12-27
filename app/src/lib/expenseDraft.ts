import type { RepeatFrequency } from '#lib/repeat.js';
import type { SplitMode } from '#lib/types.js';
import { STORAGE_KEYS } from '#lib/constants.js';
import { prefs } from '#lib/utils/prefs.js';

/**
 * A new expense being typed when the phone unloaded the app (the camera or
 * the bank's app opened meanwhile): what the form held, without its photos.
 * One per group, on this device, for an hour.
 */
export interface ExpenseDraft {
    description: string;
    /** As typed */
    amount: string;
    icon: string;
    /** The icon follows the description (not picked by hand) */
    autoIcon: boolean;
    date: string;
    payer: string;
    involved: string[];
    currency: string;
    kind: 'expense' | 'reimbursement' | 'income';
    to: string;
    splitMode: SplitMode;
    splitValues: Record<string, number>;
    repeatEvery: RepeatFrequency | '';
    notes: string;
}

const MAX_AGE = 60 * 60 * 1000;

const keyOf = (kimpayId: string) => `${STORAGE_KEYS.EXPENSE_DRAFT_PREFIX}${kimpayId}`;

export const expenseDraft = {
    save(kimpayId: string, draft: ExpenseDraft, now = Date.now()): void {
        prefs.setJSON(keyOf(kimpayId), { at: now, draft });
    },

    /** Saved or discarded: nothing to take up again. */
    clear(kimpayId: string): void {
        prefs.set(keyOf(kimpayId), null);
    },

    /**
     * The draft of this group, if recent enough, without the people who left
     * since (`members`: the ids of those in the group, null when not loaded).
     */
    read(kimpayId: string, members: readonly string[] | null, now = Date.now()): ExpenseDraft | null {
        const saved = prefs.getJSON<{ at?: number; draft?: ExpenseDraft }>(keyOf(kimpayId));
        const draft = saved?.draft;
        const age = now - (saved?.at ?? 0);
        if (!draft || !(age >= 0 && age < MAX_AGE) || typeof draft.amount !== 'string' || !Array.isArray(draft.involved)) {
            expenseDraft.clear(kimpayId);
            return null;
        }
        if (!members) return draft;
        const known = new Set(members);
        return {
            ...draft,
            payer: known.has(draft.payer) ? draft.payer : '',
            to: known.has(draft.to) ? draft.to : '',
            involved: draft.involved.filter((id) => known.has(id)),
            splitValues: Object.fromEntries(Object.entries(draft.splitValues ?? {}).filter(([id]) => known.has(id))),
        };
    },
};
