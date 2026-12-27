<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, Copy, Download, Share, SquarePlus, X } from '@lucide/svelte';
  import { fly } from '#lib/transitions.js';
  import { t } from '#lib/i18n.js';
  import { installStore } from '#lib/stores/install.svelte.js';
  import { activeKimpayGlobal } from '#lib/stores/activeKimpayGlobal.svelte.js';
  import { auth } from '#lib/stores/auth.svelte.js';
  import { toasts } from '#lib/stores/toasts.svelte.js';
  import { personalInviteLink } from '#lib/utils/members.js';
  import { copyLink } from '#lib/utils/share.js';
  import Modal from '#lib/components/ui/modals/Modal.svelte';
  import ModalHeader from '#lib/components/ui/modals/ModalHeader.svelte';
  import { get, set } from 'idb-keyval';
  import { page } from '$app/state';
  import { Button } from '#lib/components/ui/button/index.js';
  import IconTile from '#lib/components/ui/IconTile.svelte';

  let showPrompt = $state(false);

  // Offered once the app is in use: on the tabs of a group, above the tab
  // bar. Never on the home page (it would cover the onboarding forms) nor on
  // the expense forms (their save bar).
  let onGroupTab = $derived(/^\/k\/[^/]+(\/(balance|members|settings))?\/?$/.test(page.url.pathname));
  let visible = $derived(showPrompt && onGroupTab);

  $effect(() => {
    installStore.bannerVisible = visible;
  });

  onMount(async () => {
    // Listen for the beforeinstallprompt event
    window.addEventListener('beforeinstallprompt', async (e) => {
      // Update UI notify the user they can install the PWA
      // BUT ONLY ON MOBILE
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const isDismissed = (await get('kimpay_install_dismissed')) === 'true';

      if (isMobile && !isDismissed && !installStore.isStandalone) {
          // Prevent the mini-infobar from appearing on mobile
          e.preventDefault();
          
          // Stash the event so it can be triggered later.
          installStore.setPrompt(e);
          showPrompt = true;
      }
    });

    // iOS Check on mount
    const isMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isDismissed = (await get('kimpay_install_dismissed')) === 'true';
    if (isMobile && !isDismissed && !installStore.isStandalone && installStore.isIOS) {
        showPrompt = true;
    }
  });

  async function handleInstall() {
    await installStore.install();
    if (!installStore.isIOS) {
        await set('kimpay_install_dismissed', 'true');
        showPrompt = false;
    }
  }

  async function dismiss() {
    await set('kimpay_install_dismissed', 'true');
    showPrompt = false;
    installStore.showIOSInstructions = false;
  }

  // An app installed on an iPhone does not share Safari's storage: without an
  // account, it opens with no group. The link of the one on screen, mine,
  // opens it there as me.
  let groupLink = $derived.by(() => {
    const kimpay = page.url.pathname.startsWith('/k/') ? activeKimpayGlobal.kimpay : null;
    if (auth.isValid || !kimpay) return null;
    const link = `${window.location.origin}/k/${kimpay.id}`;
    const me = activeKimpayGlobal.myParticipant;
    return me ? personalInviteLink(link, me.id) : link;
  });
  let copied = $state(false);

  async function copyGroupLink() {
    if (!groupLink) return;
    if (!(await copyLink(groupLink))) {
        toasts.error($t('share.copy_error'));
        return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

{#if visible}
  <div 
    transition:fly={{ y: 50, duration: 500 }}
    class="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 right-4 z-header wide:bottom-6 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-card border bg-card/95 p-4 text-card-foreground shadow-2xl backdrop-blur-md"
  >
    <div class="flex items-center gap-3">
        <IconTile tone="primary"><Download /></IconTile>
        <div class="flex min-w-0 flex-col">
            <span class="text-sm font-bold">{$t('install.prompt.title')}</span>
            <span class="text-xs text-muted-foreground">{$t('install.prompt.desc')}</span>
        </div>
    </div>
    
    <div class="flex items-center gap-2">
        <Button size="sm" onclick={handleInstall}>
            {$t('install.prompt.button')}
        </Button>
        <Button
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground"
            onclick={dismiss}
            aria-label={$t('install.prompt.dismiss')}
        >
            <X class="size-5!" />
        </Button>
    </div>
  </div>
{/if}

<Modal
    isOpen={installStore.showIOSInstructions}
    onClose={() => (installStore.showIOSInstructions = false)}
    label={$t('install.ios.title')}
    backdropClass="bg-black/60 items-end sm:items-center"
>
    <ModalHeader
        title={$t('install.ios.title')}
        icon={Download}
        onClose={() => (installStore.showIOSInstructions = false)}
    />

    <ol class="flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
        <li>
            1. {$t('install.ios.step1')} <strong class="text-primary">{$t('install.ios.share')}</strong> <Share class="inline h-4 w-4 text-primary" />
        </li>
        <li>
            2. {$t('install.ios.step2')} <strong class="text-primary">{$t('install.ios.add_to_home')}</strong> <SquarePlus class="inline h-4 w-4 text-primary" />
        </li>
        {#if groupLink}
            <li>3. {$t('install.ios.step3')}</li>
        {/if}
    </ol>
    {#if groupLink}
        <Button variant="soft" class="w-full" onclick={copyGroupLink}>
            {#if copied}
                <Check />
                {$t('share.copy_success')}
            {:else}
                <Copy />
                {$t('share.copy_button')}
            {/if}
        </Button>
    {/if}
</Modal>
