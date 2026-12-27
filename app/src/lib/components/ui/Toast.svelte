<script lang="ts">
    import { toasts } from '#lib/stores/toasts.svelte.js';
    import { installStore } from '#lib/stores/install.svelte.js';
    import { layout } from '#lib/stores/layout.svelte.js';
    import { get } from 'svelte/store';
    import { t } from '#lib/i18n.js';
    import { fly, fade } from '#lib/transitions.js';
    import { Check, X, Info, AlertTriangle } from '@lucide/svelte';

    const icons = {
        success: Check,
        error: X,
        info: Info,
        warning: AlertTriangle
    };

    const colors = {
        success: 'bg-success',
        error: 'bg-destructive',
        info: 'bg-primary',
        warning: 'bg-warning'
    };

    let home: HTMLElement;
    let region: HTMLElement;
    // Ids of the messages written again, to be read out (see below).
    let rewritten = $state.raw<string[]>([]);

    // A dialog makes the rest of the page inert, and is painted over it: the
    // toasts move into the one on top, and back to the page once it closes.
    $effect(() => {
        const host = layout.topDialog ?? home;
        if (region.parentElement === host) return;
        host.append(region);

        // "Saved" and the dialog closed at once: the message came while its
        // place was inert, so no screen reader said it. Written again once
        // the dialog is out of the page.
        const unheard = get(toasts).filter((toast) => Date.now() - toast.at < 300).map((toast) => toast.id);
        if (unheard.length === 0) return;
        const timer = setTimeout(() => (rewritten = unheard), 250);
        return () => clearTimeout(timer);
    });

    // In a dialog: right above its footer (the save button that failed), or
    // at the bottom of the screen when it has none.
    let aboveFooter = $state<number | null>(null);

    function place() {
        if (!layout.topDialog) return;
        // (A footer scrolled out of the screen, on a phone lying down, does not count.)
        const footer = layout.topDialog.querySelector('[data-modal-footer]')?.getBoundingClientRect();
        const over = footer && footer.top < window.innerHeight ? window.innerHeight - footer.top + 8 : 0;
        // iPhone: the keyboard covers the bottom of the page.
        const screen = window.visualViewport;
        const keyboard = screen && screen.scale === 1 ? window.innerHeight - screen.height - screen.offsetTop : 0;
        const bottom = Math.max(over, keyboard > 0 ? keyboard + 8 : 0);
        aboveFooter = bottom || null;
    }

    $effect(() => {
        void layout.topDialog;
        if ($toasts.length > 0) place();
    });
</script>

<svelte:window onresize={() => { if ($toasts.length > 0) place(); }} />

<!-- Bottom of the screen (mobile-friendly), above the tab bar or the save bar,
     and above the install banner when it shows. Always in the page, so screen
     readers announce each toast added to it. -->
<div bind:this={home} class="contents">
<div
    bind:this={region}
    class="pointer-events-none fixed inset-x-4 z-toast flex flex-col items-center gap-2 {layout.topDialog
        ? 'bottom-[calc(1.5rem+env(safe-area-inset-bottom))]'
        : installStore.bannerVisible
          ? 'bottom-[calc(11rem+env(safe-area-inset-bottom))] wide:bottom-32'
          : 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))] wide:bottom-6'}"
    style:bottom={layout.topDialog && aboveFooter !== null ? `${aboveFooter}px` : undefined}
    role="status"
    aria-live="polite"
>
    {#each $toasts as toast (toast.id)}
        {@const Icon = icons[toast.type]}
        <!-- Stays while the pointer moves over it or it is focused (a pause, not
             an action); an error can be closed. Appearing under a still pointer
             (Chrome then sends a move of 0 px) does not pause it. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="pointer-events-auto flex max-w-sm items-center gap-2 rounded-card bg-foreground/90 py-2 pl-2.5 text-sm text-background shadow-lg backdrop-blur-md {toast.type === 'error' ? 'pr-1' : 'pr-4'}"
            in:fly={{ y: 20, duration: 200 }}
            out:fade={{ duration: 150 }}
            onpointermove={(e) => { if (e.movementX || e.movementY) toasts.pause(toast.id); }}
            onpointerleave={() => toasts.resume(toast.id)}
            onfocusin={() => toasts.pause(toast.id)}
            onfocusout={() => toasts.resume(toast.id)}
            data-toast
        >
            <div class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full {colors[toast.type]}" aria-hidden="true">
                <Icon class="h-3 w-3 text-background" strokeWidth={3} />
            </div>
            {#key rewritten.includes(toast.id)}<p class="font-medium">{toast.message}</p>{/key}
            {#if toast.action}
                {@const action = toast.action}
                <button
                    type="button"
                    onclick={() => { toasts.remove(toast.id); action.run(); }}
                    class="-my-1 -mr-2.5 flex h-8 shrink-0 items-center rounded-full px-2.5 font-semibold underline underline-offset-2 transition-colors hover:bg-background/15"
                >
                    {action.label}
                </button>
            {/if}
            {#if toast.type === 'error'}
                <button
                    type="button"
                    onclick={() => toasts.remove(toast.id)}
                    class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-background/80 transition-colors hover:bg-background/15 hover:text-background"
                    aria-label={$t('common.close')}
                >
                    <X class="h-4 w-4" />
                </button>
            {/if}
        </div>
    {/each}
</div>
</div>
