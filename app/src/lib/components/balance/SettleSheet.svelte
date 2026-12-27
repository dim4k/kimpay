<script lang="ts">
    import { tick, untrack } from "svelte";
    import { Calendar as CalendarIcon, Check } from "@lucide/svelte";
    import { t, locale } from '#lib/i18n.js';
    import type { Transaction } from '#lib/balance.js';
    import { convert, formatAmount, getSymbol } from '#lib/services/currency.js';
    import { fromMinor, toMinor } from '#lib/split.js';
    import { confirmUnsaved } from '#lib/unsaved.js';
    import { formatDecimal, parseDecimal } from '#lib/utils/amount.js';
    import { dayLabel, toLocalISODate } from '#lib/utils/date.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import AmountInput from '#lib/components/ui/AmountInput.svelte';
    import Calendar from '#lib/components/ui/Calendar.svelte';
    import ListGroup from '#lib/components/ui/ListGroup.svelte';
    import SummaryRow from '#lib/components/expense/SummaryRow.svelte';
    import Modal from '#lib/components/ui/modals/Modal.svelte';
    import ModalHeader from '#lib/components/ui/modals/ModalHeader.svelte';

    interface Props {
        /** The suggested payment to record (null: closed) */
        tx: Transaction | null;
        /**
         * A reimbursement already recorded, corrected (`tx` is then that one):
         * its date, as saved. Any amount then, what was paid is known.
         */
        edit?: { date: string } | null;
        /** "You" or the names of the two people */
        from: string;
        to: string;
        /** The currency the balance page shows, to tell the amount in it too */
        displayCurrency: string;
        exchangeRates: Record<string, number>;
        onClose: () => void;
        /** What was paid (in the transaction's currency), and when; throws when not recorded */
        onConfirm: (amount: number, date: string) => Promise<void>;
    }

    let { tx, edit = null, from, to, displayCurrency, exchangeRates, onClose, onConfirm }: Props = $props();

    // All of it by default, to the cent: paying part of it is a change of the
    // amount. Reset for each payment opened.
    let currency = $derived(tx?.currency ?? '');
    const toCent = (n: number) => fromMinor(toMinor(n, currency), currency);
    let due = $derived(tx ? toCent(tx.amount) : 0);
    let amount = $state('');
    let date = $state(toLocalISODate());
    // As it opened, to tell what was changed.
    let initial = $state({ amount: '', date: '' });
    let savedDay = $derived(edit ? edit.date.slice(0, 10) : '');
    let opened = $derived(tx ? `${tx.from}>${tx.to}>${due}>${savedDay}` : null);
    $effect(() => {
        if (!opened) return;
        untrack(() => {
            amount = formatDecimal(due, $locale);
            date = savedDay || toLocalISODate();
            initial = { amount, date };
            pickingDate = false;
        });
    });

    let value = $derived(toCent(parseDecimal(amount)));
    let tooMuch = $derived(!edit && value > due);
    let remaining = $derived(!edit && value > 0 && !tooMuch ? toCent(due - value) : 0);
    // In the currency shown, when it is another one and its rate is known.
    let inDisplay = $derived(
        value > 0 && displayCurrency && displayCurrency !== currency ? convert(value, currency, displayCurrency, exchangeRates) : null
    );
    let today = $derived(toLocalISODate());
    // The day, as in the expense form: a row, the calendar when tapped.
    let pickingDate = $state(false);
    let dateSummary = $derived(dayLabel(date, $locale, { today: $t('datepicker.today'), yesterday: $t('date.yesterday') }));
    let isSaving = $state(false);

    // The focus follows: in the calendar, then back on the row.
    let dateArea = $state<HTMLElement>();

    async function showCalendar(shown: boolean) {
        pickingDate = shown;
        await tick();
        dateArea?.querySelector<HTMLElement>(shown ? '[data-iso][tabindex="0"]' : 'button')?.focus();
    }

    // Closed with the amount or the date changed: asked first (recorded from
    // the question, if it can be).
    let changed = $derived(date !== initial.date || value !== toCent(parseDecimal(initial.amount)));

    function requestClose() {
        if (isSaving) return;
        if (!changed) onClose();
        else confirmUnsaved({ save: value > 0 && !tooMuch ? confirm : undefined, discard: onClose });
    }

    let title = $derived(edit ? $t('expense.reimbursement.edit') : $t('balance.settle.modal.title'));

    async function confirm() {
        if (!tx || value <= 0 || tooMuch || isSaving) return;
        isSaving = true;
        try {
            // Today: now, to keep the order of the day. Another day: that day.
            // Corrected, the same day: its date as saved.
            const when = edit && date === savedDay ? edit.date : date === today || !date ? new Date().toISOString() : new Date(date).toISOString();
            await onConfirm(value, when);
            onClose();
        } catch {
            // Not recorded: the caller said why, the sheet stays open.
        } finally {
            isSaving = false;
        }
    }
</script>

{#snippet footer()}
    <Button size="lg" class="w-full" onclick={confirm} loading={isSaving} disabled={value <= 0 || tooMuch}>
        <Check class="size-5!" />
        {edit ? $t('common.save') : $t('balance.settle.confirm')}
    </Button>
{/snippet}

<Modal isOpen={!!tx} onClose={isSaving ? undefined : requestClose} variant="sheet" label={title} footer={tx ? footer : undefined}>
    {#snippet header()}
        <ModalHeader
            {title}
            description={edit ? `${from} → ${to}` : $t('balance.settle.sheet.desc', { from, to })}
            align="start"
            onClose={isSaving ? undefined : requestClose}
        />
    {/snippet}
    {#if tx}

        <!-- The same amount as an expense's: what was paid, all of it by default. -->
        <div class="space-y-2">
            <AmountInput
                id="settle-amount"
                label={$t('balance.settle.amount_label')}
                bind:value={amount}
                invalid={tooMuch}
                describedby="settle-amount-hint"
                onenter={confirm}
            >
                {#snippet below()}
                    <span class="flex h-8 items-center gap-1.5 rounded-control bg-muted px-2.5 text-xs font-medium">
                        <span>{getSymbol(tx!.currency)}</span>
                        <span>{tx!.currency}</span>
                    </span>
                {/snippet}
            </AmountInput>
            <p id="settle-amount-hint" class="text-center text-sm {tooMuch ? 'text-destructive' : 'text-muted-foreground'}" aria-live="polite">
                {#if tooMuch}
                    {$t('balance.settle.too_much', { amount: formatAmount(due, tx.currency, $locale) })}
                {:else if remaining > 0}
                    {$t('balance.settle.remaining', { amount: formatAmount(remaining, tx.currency, $locale) })}
                {:else if inDisplay !== null}
                    ≈ {formatAmount(inDisplay, displayCurrency, $locale)}
                {:else if !edit}
                    {$t('balance.settle.partial_hint')}
                {/if}
            </p>
        </div>

        <div bind:this={dateArea}>
        {#if pickingDate}
            <Calendar bind:value={date} max={today} label={$t('expense.form.date_label')} onselect={() => showCalendar(false)} />
        {:else}
            <ListGroup>
                <SummaryRow label={$t('expense.form.date_label')} icon={CalendarIcon} onclick={() => showCalendar(true)}>
                    <span class="truncate first-letter:uppercase">{dateSummary}</span>
                </SummaryRow>
            </ListGroup>
        {/if}
        </div>
    {/if}
</Modal>
