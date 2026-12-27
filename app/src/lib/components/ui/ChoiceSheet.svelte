<script lang="ts">
    import { Check, Search } from '@lucide/svelte';
    import { Input } from '#lib/components/ui/input/index.js';
    import { t } from '#lib/i18n.js';
    import ListGroup from '#lib/components/ui/ListGroup.svelte';
    import ListRow from '#lib/components/ui/ListRow.svelte';
    import Modal from '#lib/components/ui/modals/Modal.svelte';
    import ModalHeader from '#lib/components/ui/modals/ModalHeader.svelte';

    export interface Choice {
        value: string;
        label: string;
        /** Under the label (a currency's name) */
        detail?: string;
        /** Before the label (a symbol), in a tile */
        lead?: string;
        /** Its language, read out right (the languages' own names) */
        lang?: string;
    }

    /**
     * One choice in a list too long for a segmented control (currency,
     * language): a sheet of its own, over whatever opened it, with a search
     * when the list is long.
     */
    let {
        isOpen,
        title,
        choices,
        value,
        onselect,
        onClose,
        searchPlaceholder,
        noResult,
    }: {
        isOpen: boolean;
        title: string;
        choices: Choice[];
        value: string;
        onselect: (value: string) => void;
        onClose: () => void;
        /** Shows a search field */
        searchPlaceholder?: string;
        /** "No currency for “{query}”" */
        noResult?: (query: string) => string;
    } = $props();

    let query = $state('');
    $effect(() => {
        if (!isOpen) return;
        query = '';
        moved = null;
    });

    function normalize(text: string): string {
        return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    }

    let shown = $derived.by(() => {
        const q = normalize(query.trim());
        if (!q) return choices;
        return choices.filter((c) => normalize(`${c.value} ${c.label} ${c.detail ?? ''} ${c.lead ?? ''}`).includes(q));
    });

    function choose(next: string) {
        onselect(next);
        onClose();
    }

    // A radio group: one Tab stop, the arrows go from one choice to the next.
    // They only move the focus: choosing closes the sheet (Enter or Space).
    let moved = $state<string | null>(null);
    let tabbable = $derived([moved, value].find((v) => shown.some((c) => c.value === v)) ?? shown[0]?.value);

    function onkeydown(e: KeyboardEvent) {
        const i = shown.findIndex((c) => c.value === tabbable);
        const next = ({ ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: shown.length - 1 } as Record<string, number>)[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const index = (next + shown.length) % shown.length;
        moved = shown[index]!.value;
        (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus();
    }

    // Read out while typing: how many are left.
    let found = $derived.by(() => {
        const text = query.trim();
        if (!text) return '';
        return shown.length > 0 ? $t('filter.results', { count: String(shown.length) }) : (noResult?.(text) ?? '');
    });

    // Typing right away on a computer; on a phone, the keyboard would cover the list.
    function focusOnDesktop(node: HTMLInputElement) {
        if (window.matchMedia('(pointer: fine)').matches) node.focus();
    }
</script>

<Modal {isOpen} {onClose} variant="sheet" label={title} class="space-y-4">
    <ModalHeader {title} align="start" {onClose} />

    {#if searchPlaceholder}
        <div class="relative">
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
                type="search"
                bind:value={query}
                {@attach focusOnDesktop}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                autocomplete="off"
                class="pl-9"
            />
        </div>
    {/if}

    <p class="sr-only" role="status">{found}</p>

    <!-- With a search, a fixed height: the sheet does not shrink with the
         results, down behind the phone's keyboard. -->
    <div class={searchPlaceholder ? '-mx-2 h-[min(50dvh,22rem)] overflow-y-auto px-2' : ''}>
        {#if shown.length === 0}
            <p class="py-8 text-center text-sm text-muted-foreground">{noResult?.(query.trim()) ?? ''}</p>
        {:else}
            <ListGroup>
                <div role="radiogroup" aria-label={title} tabindex="-1" {onkeydown} class="divide-y divide-border rounded-[inherit]">
                    {#each shown as choice (choice.value)}
                        {#snippet symbol()}
                            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-muted text-base font-semibold" aria-hidden="true">{choice.lead}</span>
                        {/snippet}
                        <ListRow
                            title={choice.label}
                            subtitle={choice.detail}
                            role="radio"
                            aria-checked={choice.value === value}
                            tabindex={choice.value === tabbable ? 0 : -1}
                            lang={choice.lang}
                            onclick={() => choose(choice.value)}
                            class="py-2"
                            lead={choice.lead ? symbol : undefined}
                        >
                            {#snippet trailing()}
                                {#if choice.value === value}<Check class="h-5 w-5 shrink-0 text-primary" />{/if}
                            {/snippet}
                        </ListRow>
                    {/each}
                </div>
            </ListGroup>
        {/if}
    </div>
</Modal>
