<script lang="ts">
    import type { Component, Snippet } from 'svelte';
    import type { LucideProps } from '@lucide/svelte';
    import ListRow from '#lib/components/ui/ListRow.svelte';
    import { t } from '#lib/i18n.js';

    /**
     * A row of the expense form's summary (a ListGroup): what is set, under
     * its name. Opens the panel where it is changed.
     */
    let {
        id,
        label,
        icon: Icon,
        lead,
        invalid = false,
        changed = false,
        onclick,
        children,
    }: {
        /** To give it the focus back once its panel closes */
        id?: string;
        label: string;
        icon?: Component<LucideProps>;
        /** Custom leading content (avatars), instead of `icon` */
        lead?: Snippet;
        /** What is set needs fixing (shown in red) */
        invalid?: boolean;
        /** An expense edited: this setting is not what was saved */
        changed?: boolean | undefined;
        onclick: () => void;
        /** What is set */
        children: Snippet;
    } = $props();
</script>

<ListRow {id} icon={Icon} {lead} tone={invalid ? 'danger' : 'default'} {onclick}>
    {#snippet overline()}
        <span class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <span class="truncate">{label}</span>
            {#if changed}
                <span class="flex shrink-0 items-center gap-1 font-medium text-primary" data-testid="changed">
                    <span class="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true"></span>
                    {$t('expense.form.changed')}
                </span>
            {/if}
        </span>
    {/snippet}
    {#snippet title()}
        {@render children()}
    {/snippet}
</ListRow>
