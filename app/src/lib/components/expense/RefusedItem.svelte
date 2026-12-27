<script lang="ts">
    import { t, locale } from '#lib/i18n.js';
    import { DEFAULT_EXPENSE_EMOJI } from '#lib/constants.js';
    import { formatAmount } from '#lib/services/currency.js';
    import { modals } from '#lib/stores/modals.svelte.js';
    import { notifyError } from '#lib/utils/notify.js';
    import type { RefusedItem } from '#lib/stores/queue.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import IconTile from '#lib/components/ui/IconTile.svelte';

    /**
     * Something added or changed offline that the server refused: a line of
     * the expense list (a ListGroup), until sent again or dropped.
     */
    let { item, onRetry, onDrop }: {
        item: RefusedItem;
        onRetry: () => Promise<void>;
        onDrop: () => Promise<void>;
    } = $props();

    let name = $derived(item.reimbursement ? $t('balance.reimbursement') : item.name);
    let isRetrying = $state(false);

    async function retry() {
        isRetrying = true;
        try {
            await onRetry();
        } catch (e) {
            notifyError(e, 'Failed to retry a refused action');
        } finally {
            isRetrying = false;
        }
    }

    // It exists nowhere else: asked first.
    function drop() {
        modals.confirm({
            title: $t('refused.drop_title'),
            description: $t('expense.form.discard_desc'),
            confirmText: $t('common.delete'),
            cancelText: $t('common.cancel'),
            variant: 'destructive',
            onConfirm: async () => {
                try {
                    await onDrop();
                } catch (e) {
                    notifyError(e, 'Failed to drop a refused action');
                }
            },
        });
    }
</script>

<div class="space-y-1 px-4 py-3" data-testid="refused-item">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        {#if item.amount !== null}
            <IconTile tone="muted" class="text-foreground">{item.icon || DEFAULT_EXPENSE_EMOJI}</IconTile>
        {/if}
        <span class="min-w-0 flex-1 basis-18">
            <span class="block text-sm font-medium text-destructive">{$t(item.status)}</span>
            <span class="block truncate text-base font-medium">{name}</span>
        </span>
        {#if item.amount !== null}
            <span class="ml-auto shrink-0 whitespace-nowrap text-base font-semibold tabular-nums text-muted-foreground">
                {formatAmount(item.amount, item.currency, $locale)}
            </span>
        {/if}
    </div>
    <div class="-mx-3 flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" class="text-primary hover:bg-primary-soft" onclick={retry} loading={isRetrying} aria-label="{$t('common.retry')}: {name}">{$t('common.retry')}</Button>
        <Button variant="ghost-destructive" size="sm" onclick={drop} disabled={isRetrying} aria-label="{$t('common.delete')}: {name}">{$t('common.delete')}</Button>
    </div>
</div>
