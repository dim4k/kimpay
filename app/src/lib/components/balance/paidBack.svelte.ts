import { get } from 'svelte/store';
import { t } from '#lib/i18n.js';
import { modals } from '#lib/stores/modals.svelte.js';
import { toasts } from '#lib/stores/toasts.svelte.js';
import type { Transaction } from '#lib/balance.js';
import type { ActiveKimpay } from '#lib/stores/activeKimpay.svelte.js';

/** Records a payment as a reimbursement, and says so (throws when it could not be). */
export async function recordPayment(activeKimpay: ActiveKimpay, tx: Transaction, amount = tx.amount, date?: string): Promise<void> {
    const translate = get(t);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a value, never rendered
    const when = date ?? new Date().toISOString();
    const result = await activeKimpay.recordReimbursement(tx, translate('balance.reimbursement'), amount, when);
    toasts.success(translate(result === 'queued' ? 'toast.queued' : 'toast.reimbursement_added'));
}

/**
 * Paid in PayPal or Revolut: back in the app, asks whether it went through.
 * Opening the link proves nothing: only a "yes" records the payment. To call
 * while a component is created; gives the handler of its payment links.
 */
export function askWhenBack(group: () => ActiveKimpay | undefined, shown: (tx: Transaction) => string): (tx: Transaction, service: string) => void {
    let opened: { to: string; service: string; left: boolean } | null = null;

    function ask(activeKimpay: ActiveKimpay, tx: Transaction, service: string) {
        const translate = get(t);
        modals.confirm({
            title: translate('balance.paid_back.title', { name: activeKimpay.participantsById.get(tx.to)?.name || translate('common.unknown') }),
            description: translate('balance.paid_back.desc', { amount: shown(tx), service }),
            confirmText: translate('balance.paid_back.confirm'),
            cancelText: translate('balance.paid_back.not_yet'),
            onConfirm: () => recordPayment(activeKimpay, tx),
        });
    }

    $effect(() => {
        const onVisibility = () => {
            if (!opened) return;
            if (document.visibilityState === 'hidden') {
                opened.left = true;
                return;
            }
            if (!opened.left) return;
            const { to, service } = opened;
            opened = null;
            const activeKimpay = group();
            const myId = activeKimpay?.myParticipantId;
            // Still owed (nobody settled it meanwhile)?
            const tx = activeKimpay?.transactions.find((x) => x.from === myId && x.to === to);
            if (activeKimpay && tx) ask(activeKimpay, tx, service);
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    });

    return (tx, service) => (opened = { to: tx.to, service, left: false });
}
