import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expenseDraft, type ExpenseDraft } from '../../src/lib/expenseDraft';

const MINUTE = 60_000;
const NOW = 1_800_000_000_000;

const draft: ExpenseDraft = {
    description: 'Groceries',
    amount: '12,5',
    icon: '🛒',
    autoIcon: true,
    date: '2026-12-27',
    payer: 'a',
    involved: ['a', 'b', 'c'],
    currency: 'EUR',
    kind: 'expense',
    to: '',
    splitMode: 'shares',
    splitValues: { a: 1, b: 2, c: 1 },
    repeatEvery: '',
    notes: 'milk',
};

beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
    });
});

afterEach(() => vi.unstubAllGlobals());

describe('expenseDraft', () => {
    it('gives back what was typed, in its own group only', () => {
        expenseDraft.save('k1', draft, NOW);
        expect(expenseDraft.read('k1', ['a', 'b', 'c'], NOW + MINUTE)).toEqual(draft);
        expect(expenseDraft.read('k2', ['a', 'b', 'c'], NOW + MINUTE)).toBeNull();
    });

    it('lasts under an hour, and is then forgotten', () => {
        expenseDraft.save('k1', draft, NOW);
        expect(expenseDraft.read('k1', null, NOW + 59 * MINUTE)).not.toBeNull();
        expect(expenseDraft.read('k1', null, NOW + 60 * MINUTE)).toBeNull();
        expect(expenseDraft.read('k1', null, NOW + MINUTE)).toBeNull();
    });

    it('is gone once saved or discarded', () => {
        expenseDraft.save('k1', draft, NOW);
        expenseDraft.clear('k1');
        expect(expenseDraft.read('k1', null, NOW)).toBeNull();
    });

    it('leaves out the people who left the group since', () => {
        expenseDraft.save('k1', draft, NOW);
        expect(expenseDraft.read('k1', ['b', 'c'], NOW)).toMatchObject({
            payer: '',
            involved: ['b', 'c'],
            splitValues: { b: 2, c: 1 },
        });
    });

    it('ignores what it cannot read', () => {
        localStorage.setItem('kimpay_expense_draft_k1', '{"at":' + NOW + ',"draft":{"amount":3}}');
        expect(expenseDraft.read('k1', null, NOW)).toBeNull();
    });
});
