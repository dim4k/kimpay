<script lang="ts">
  import { Check, ChevronDown, Menu, WifiOff, LayoutDashboard } from "@lucide/svelte";
  import Logo from "#lib/components/ui/Logo.svelte";
  import { t } from '#lib/i18n.js';
  import { slide } from '#lib/transitions.js';
  import { activeKimpayGlobal } from '#lib/stores/activeKimpayGlobal.svelte.js';
  import { recentsStore } from '#lib/stores/recents.svelte.js';
  import { archiveStore } from '#lib/stores/archive.svelte.js';
  import Avatar from '#lib/components/ui/Avatar.svelte';
  import IconTile from '#lib/components/ui/IconTile.svelte';
  import ListGroup from '#lib/components/ui/ListGroup.svelte';
  import ListRow from '#lib/components/ui/ListRow.svelte';
  import Modal from '#lib/components/ui/modals/Modal.svelte';
  import ModalHeader from '#lib/components/ui/modals/ModalHeader.svelte';
  import ProfilePanel from '#lib/components/profile/ProfilePanel.svelte';
  import { profileMenu } from '#lib/stores/profileMenu.svelte.js';

  import OfflineHelpModal from '#lib/components/ui/modals/OfflineHelpModal.svelte';
  import { offlineStore } from '#lib/stores/offline.svelte.js';
  import { afterNavigate } from '$app/navigation';
  import { auth } from '#lib/stores/auth.svelte.js';
  import { page } from '$app/state';
  import { haptic } from '#lib/utils/haptic.js';
  import { DEFAULT_GROUP_ICON } from '#lib/constants.js';
  import type { RecentKimpay } from '#lib/types.js';

  let isSwitcherOpen = $state(false);
  // Computers: the switcher and the profile open as menus under their button.
  let switcherButton = $state<HTMLElement>();
  let profileButton = $state<HTMLElement>();
  let showOfflineHelp = $state(false);
  // Asks first when a name typed in the profile is not saved.
  let profilePanel = $state<ReturnType<typeof ProfilePanel>>();
  const closeProfile = () => (profilePanel ? profilePanel.requestClose() : profileMenu.close());

  // Only show Kimpay context if we are actually on a /k/[id] route
  let isInKimpayContext = $derived(page.url.pathname.startsWith('/k/'));
  let currentParticipant = $derived(isInKimpayContext ? activeKimpayGlobal.myParticipant : null);
  let currentKimpay = $derived(isInKimpayContext ? activeKimpayGlobal.kimpay : null);

  // Archived Kimpays are folded, as on the home page (the current one stays
  // in the list, with its check).
  let switcherKimpays = $derived(recentsStore.recentKimpays.filter(k => !archiveStore.has(k.id) || k.id === currentKimpay?.id));
  let archivedKimpays = $derived(recentsStore.recentKimpays.filter(k => archiveStore.has(k.id) && k.id !== currentKimpay?.id));
  let isArchiveOpen = $state(false);

  afterNavigate(({ shallow, type }) => {
    if (shallow && type === 'goto') return;

    profileMenu.close();
    isSwitcherOpen = false;
    isArchiveOpen = false;
  });

  // Past the header and the rail of tabs (keyboard). The page can only be
  // focused for that: otherwise any click in it would do it.
  function skipToContent(e: MouseEvent) {
    e.preventDefault();
    const content = document.getElementById('content');
    if (!content) return;
    content.tabIndex = -1;
    content.addEventListener('blur', () => content.removeAttribute('tabindex'), { once: true });
    content.focus();
  }
</script>

{#snippet switcherRow(k: RecentKimpay, currentId: string)}
  {@const isCurrent = k.id === currentId}
  <ListRow
    title={k.name}
    href="/k/{k.id}"
    data-sveltekit-preload-data="false"
    onclick={() => { haptic('light'); isSwitcherOpen = false; }}
    aria-current={isCurrent ? 'page' : undefined}
    selected={isCurrent}
    class="py-2"
  >
    {#snippet lead()}<IconTile size="sm">{k.icon || DEFAULT_GROUP_ICON}</IconTile>{/snippet}
    {#snippet trailing()}{#if isCurrent}<Check class="h-4 w-4 shrink-0 text-primary" />{/if}{/snippet}
  </ListRow>
{/snippet}

{#snippet groupSwitcher(currentId: string)}
  <div class="space-y-3">
    <ListGroup>
      {#each switcherKimpays as k (k.id)}
        {@render switcherRow(k, currentId)}
      {/each}
    </ListGroup>
    {#if archivedKimpays.length > 0}
      <div class="space-y-2">
        <button
          type="button"
          onclick={() => isArchiveOpen = !isArchiveOpen}
          aria-expanded={isArchiveOpen}
          class="relative flex items-center gap-1.5 px-1 text-sm font-medium text-muted-foreground transition-colors after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:text-foreground"
        >
          <ChevronDown class="h-4 w-4 transition-transform {isArchiveOpen ? 'rotate-180' : ''}" />
          {$t('home.archive.title', { count: String(archivedKimpays.length) })}
        </button>
        {#if isArchiveOpen}
          <div transition:slide={{ duration: 150 }}>
            <ListGroup>
              {#each archivedKimpays as k (k.id)}
                {@render switcherRow(k, currentId)}
              {/each}
            </ListGroup>
          </div>
        {/if}
      </div>
    {/if}
    <ListGroup>
      <ListRow icon={LayoutDashboard} title={$t('my_kimpays.title')} href="/" />
    </ListGroup>
  </div>
{/snippet}

<!-- A container: with the text so enlarged that the group's name has no room
     left, the logo goes (the list of groups, behind the name, leads home too). -->
<header class="@container sticky top-0 z-header border-b bg-card/90 backdrop-blur-md">
  {#if isInKimpayContext}
    <a
      href="#content"
      onclick={skipToContent}
      class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-1.5 focus:z-raised focus:flex focus:h-11 focus:items-center focus:rounded-control focus:bg-primary focus:px-4 focus:text-sm focus:font-semibold focus:text-primary-foreground"
    >
      {$t('nav.skip')}
    </a>
  {/if}
  <!-- Computers: across the window, the logo over the rail of tabs. -->
  <div class="mx-auto flex h-14 max-w-2xl items-center gap-2 px-4 wide:max-w-none wide:pl-6 wide:pr-5 @max-[17rem]:gap-1 @max-[17rem]:px-2">
    {#if currentKimpay}
      <!-- Inside a group: the logo leads home, the title switches groups.
           No back chevron: the group's pages are tabs, not a history. -->
      <a
        href="/"
        onclick={() => haptic('light')}
        class="-ml-1.5 flex h-11 w-11 shrink-0 @max-[17rem]:hidden items-center justify-center rounded-control transition-colors hover:bg-muted"
        aria-label={$t('my_kimpays.title')}
        title={$t('my_kimpays.title')}
      >
        <Logo class="h-8 w-8 text-primary" />
      </a>
      <div class="min-w-0 flex-1">
        <button
          bind:this={switcherButton}
          onclick={() => isSwitcherOpen = !isSwitcherOpen}
          class="-ml-1 flex h-11 max-w-full items-center gap-1 rounded-control px-2 transition-colors hover:bg-muted"
          aria-haspopup="dialog"
          aria-expanded={isSwitcherOpen}
          title={$t('header.switch_group')}
        >
          <span class="truncate text-base font-bold">
            <!-- A group just created: its emoji jumps once. -->
            <span aria-hidden="true" class="inline-block {page.state.justCreated ? 'animate-celebrate' : ''}">{currentKimpay.icon || DEFAULT_GROUP_ICON}</span>
            {currentKimpay.name}
          </span>
          <!-- Tells the title opens the other groups. -->
          <ChevronDown class="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 {isSwitcherOpen ? 'rotate-180' : ''}" />
        </button>
      </div>
    {:else}
      <a href="/" onclick={() => haptic('light')} class="flex items-center gap-2">
        <Logo class="h-8 w-8 text-primary" />
        <span class="text-xl font-bold tracking-tight text-gradient-brand">Kimpay</span>
      </a>
      <div class="flex-1"></div>
    {/if}

    {#if offlineStore.isOffline}
      <button
        onclick={() => showOfflineHelp = true}
        class="flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-muted px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        title={$t(offlineStore.serverDown ? 'offline.server_title' : 'offline.modal.title')}
      >
        <WifiOff class="h-3.5 w-3.5" />
        <span class="@max-[17rem]:sr-only">{$t('common.offline')}</span>
      </button>
    {/if}

    <div class="shrink-0">
      <button
        bind:this={profileButton}
        onclick={() => (profileMenu.isOpen ? closeProfile() : profileMenu.open())}
        class="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-muted"
        title={$t('profile.title')}
        aria-label={$t('profile.title')}
        aria-haspopup="dialog"
        aria-expanded={profileMenu.isOpen}
      >
        {#if currentKimpay}
          <Avatar name={currentParticipant ? currentParticipant.name : "?"} record={currentParticipant} class="h-9 w-9 text-xs" />
        {:else if auth.user}
          <Avatar name={auth.user.name} record={auth.user} class="h-9 w-9 text-xs" />
        {:else}
          <Menu class="h-6 w-6" />
        {/if}
      </button>
    </div>
  </div>
</header>

<!-- Sheets like the app's others on phones (from the bottom), menus under their button on computers. -->
{#if currentKimpay}
  <Modal isOpen={isSwitcherOpen} onClose={() => isSwitcherOpen = false} variant="sheet" anchor={switcherButton} label={$t('header.switch_group')}>
    <ModalHeader title={$t('header.switch_group')} align="start" onClose={() => isSwitcherOpen = false} />
    {@render groupSwitcher(currentKimpay.id)}
  </Modal>
{/if}
<Modal isOpen={profileMenu.isOpen} onClose={closeProfile} variant="sheet" anchor={profileButton} align="end" label={$t('profile.title')}>
  <ProfilePanel bind:this={profilePanel} onClose={() => profileMenu.close()} />
</Modal>

<OfflineHelpModal isOpen={showOfflineHelp} onClose={() => showOfflineHelp = false} />
