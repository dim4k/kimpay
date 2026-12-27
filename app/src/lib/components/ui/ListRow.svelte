<script lang="ts">
    import type { Component, Snippet } from 'svelte';
    import type { HTMLAttributes } from 'svelte/elements';
    import type { LucideProps } from '@lucide/svelte';
    import { ChevronRight, ArrowUpRight } from '@lucide/svelte';
    import { cn } from '#lib/utils/cn.js';
    import IconTile from './IconTile.svelte';

    /**
     * The row of every list. Anything else it is given (`role`, `lang`,
     * `aria-*`, `data-*`...) goes on the row itself.
     */
    interface Props extends Omit<HTMLAttributes<HTMLElement>, 'title' | 'class' | 'onclick' | 'children'> {
        title: string | Snippet;
        /** Small, above the title: what the title is the value of ("Paid by") */
        overline?: string | Snippet | undefined;
        subtitle?: string | undefined;
        /** Current value, shown on the right (e.g. "PayPal", "EUR") */
        value?: string | undefined;
        icon?: Component<LucideProps> | undefined;
        /** Custom leading content (avatar, emoji...), instead of `icon` */
        lead?: Snippet | undefined;
        /** Custom trailing content, instead of `value` and the chevron */
        trailing?: Snippet | undefined;
        href?: string;
        /** Opens in a new tab, with an outgoing arrow instead of the chevron */
        external?: boolean;
        onclick?: (() => void) | undefined;
        disabled?: boolean;
        /** The current one of the list: tinted */
        selected?: boolean;
        tone?: 'default' | 'danger';
        class?: string;
    }

    let {
        title,
        overline,
        subtitle,
        value,
        icon: Icon,
        lead,
        trailing,
        href,
        external = false,
        onclick,
        disabled = false,
        selected = false,
        tone = 'default',
        class: className = '',
        ...rest
    }: Props = $props();

    let interactive = $derived(!!href || !!onclick);
    let classes = $derived(cn(
        'flex w-full min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left first:rounded-t-[inherit] last:rounded-b-[inherit]',
        interactive && 'transition-colors duration-150 hover:bg-muted/60 focus-ring-inset disabled:pointer-events-none disabled:opacity-50',
        selected && 'bg-muted/60',
        className
    ));
</script>

{#snippet content()}
    {#if lead}
        {@render lead()}
    {:else if Icon}
        <IconTile size="sm" tone={tone === 'danger' ? 'danger' : 'muted'}><Icon /></IconTile>
    {/if}
    <!-- Its least width, in rem: with the text enlarged a lot, what follows goes
         under the title rather than over it. -->
    <span class="flex min-w-0 flex-1 basis-10 flex-col">
        {#if typeof overline === 'string'}
            <span class="truncate text-sm text-muted-foreground">{overline}</span>
        {:else}
            {@render overline?.()}
        {/if}
        {#if typeof title === 'string'}
            <span class="truncate text-base font-medium {tone === 'danger' ? 'text-destructive' : 'text-foreground'}">{title}</span>
        {:else}
            <span class="flex min-w-0 items-center gap-2 text-base font-medium {tone === 'danger' ? 'text-destructive' : 'text-foreground'}">{@render title()}</span>
        {/if}
        {#if subtitle}
            <span class="text-sm text-pretty text-muted-foreground">{subtitle}</span>
        {/if}
    </span>
    {#if trailing}
        {@render trailing()}
    {:else}
        {#if value}
            <span class="ml-auto max-w-[40%] shrink-0 truncate text-sm text-muted-foreground">{value}</span>
        {/if}
        {#if external}
            <ArrowUpRight class="h-4 w-4 shrink-0 text-muted-foreground {value ? '' : 'ml-auto'}" />
        {:else if interactive}
            <ChevronRight class="h-4 w-4 shrink-0 text-muted-foreground {value ? '' : 'ml-auto'}" />
        {/if}
    {/if}
{/snippet}

{#if href}
    <a {...rest} {href} {onclick} class={classes} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
        {@render content()}
    </a>
{:else if onclick}
    <button {...rest} type="button" {onclick} {disabled} class={classes}>
        {@render content()}
    </button>
{:else}
    <div {...rest} class={classes}>
        {@render content()}
    </div>
{/if}
