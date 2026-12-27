import { describe, it, expect } from 'vitest';
import { expenseRuns } from '../../src/lib/utils/runs';

const item = (id: string, is_reimbursement = false) => ({ id, is_reimbursement });

describe('expenseRuns', () => {
    it('keeps the order, cutting where reimbursements start and stop', () => {
        const runs = expenseRuns([item('a'), item('b'), item('r1', true), item('r2', true), item('c')]);
        expect(runs.map((r) => [r.key, r.reimbursement, r.items.map((i) => i.id)])).toEqual([
            ['a', false, ['a', 'b']],
            ['r1', true, ['r1', 'r2']],
            ['c', false, ['c']],
        ]);
    });

    it('does not cut between "no" and "not said" (an expense just added)', () => {
        const items = [{ id: 'a' }, item('b'), { id: 'c' }] as { id: string; is_reimbursement: boolean }[];
        expect(expenseRuns(items)).toHaveLength(1);
        expect(expenseRuns(items)[0]!.reimbursement).toBe(false);
    });

    it('stays empty without items', () => {
        expect(expenseRuns([])).toEqual([]);
    });
});
