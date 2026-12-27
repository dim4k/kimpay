<script lang="ts">
    import type { Snippet } from 'svelte';

    /**
     * The buttons closing a dialog, side by side and of equal width: the
     * secondary action first, the main one last (under the thumb). Stacked
     * when the text is so enlarged that they would not fit.
     */
    let { children }: { children: Snippet } = $props();
</script>

<div class="@container">
    <div class="grid auto-cols-fr grid-flow-col gap-3 @max-[14rem]:grid-flow-row">
        {@render children()}
    </div>
</div>
