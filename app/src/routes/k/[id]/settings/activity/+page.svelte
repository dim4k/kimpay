<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { ChevronLeft } from "@lucide/svelte";
  import { t } from '#lib/i18n.js';
  import { getActiveKimpayContext } from '#lib/stores/activeKimpay.svelte.js';
  import ActivityFeed from '#lib/components/activity/ActivityFeed.svelte';

  const ctx = getActiveKimpayContext();
  let kimpayId = $derived(ctx.value?.id ?? '');

  // Opened from the settings: the arrow goes back to them, as the phone's
  // Back does. From elsewhere (the list, a link), they take this page's place.
  let fromSettings = false;
  afterNavigate(({ from, type }) => {
      fromSettings = type === 'link' && !!from?.url.pathname.endsWith('/settings');
  });

  function back(e: MouseEvent) {
      if (!fromSettings || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      history.back();
  }
</script>

<div class="mx-auto w-full max-w-2xl space-y-5 px-4 py-4">
    <div class="flex items-center gap-1">
        <a
            href="/k/{kimpayId}/settings"
            data-sveltekit-replacestate
            onclick={back}
            class="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={$t('nav.settings')}
            title={$t('nav.settings')}
        >
            <ChevronLeft class="h-5 w-5" />
        </a>
        <h1 class="text-xl font-bold">{$t('activity.title')}</h1>
    </div>

    <ActivityFeed />
</div>
