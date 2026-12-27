<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import '../app.css';
    import InstallPrompt from "#lib/components/ui/InstallPrompt.svelte";
    import GlobalModals from "#lib/components/GlobalModals.svelte";
    import SiteHeader from "#lib/components/layout/SiteHeader.svelte";
    import Toast from "#lib/components/ui/Toast.svelte";
    import { locale, t } from '#lib/i18n.js';
    import { theme } from '#lib/theme.js';
    import { onMount } from 'svelte';
    import { afterNavigate, beforeNavigate } from '$app/navigation';
    import { page, updated } from '$app/state';
    import type { LayoutProps } from './$types';
    import { recentsStore } from '#lib/stores/recents.svelte.js';
    import { toasts } from '#lib/stores/toasts.svelte.js';
    import { modals } from '#lib/stores/modals.svelte.js';
    import { auth } from '#lib/stores/auth.svelte.js';
    import { storageService } from '#lib/services/storage.js';
    import { offlineStore } from '#lib/stores/offline.svelte.js';
    import { afterLogin } from '#lib/services/session.js';
    import { activeKimpayGlobal } from '#lib/stores/activeKimpayGlobal.svelte.js';
    import { pageTitle } from '#lib/pageTitle.js';

    let { children }: LayoutProps = $props();

    // Expense forms are full-screen, with their own top bar.
    let isFormRoute = $derived(/^\/k\/[^/]+\/(add|edit)(\/|$)/.test(page.url.pathname));

    // The inner scroll container. Since scrolling now happens inside <main>
    // (not the document), reset it to the top on each navigation.
    let mainEl = $state<HTMLElement>();

    afterNavigate((navigation) => {
        // Shallow (a sheet or its panel, opened or closed): same page, same place.
        if (navigation.shallow) return;

        mainEl?.scrollTo({ top: 0 });
    });

    // The scrollbar's width: a panel on the right (computers) covers it, the
    // page under it makes room for the rest.
    $effect(() => {
        const main = mainEl;
        if (!main) return;
        const measure = () => document.documentElement.style.setProperty('--scrollbar-width', `${main.offsetWidth - main.clientWidth}px`);
        const observer = new ResizeObserver(measure);
        observer.observe(main);
        return () => observer.disconnect();
    });

    // A new version was deployed: turn the next navigation into a full page
    // load so the old client never mixes stale chunks with the new build.
    beforeNavigate(({ willUnload, to, shallow, type }) => {
        if (shallow && type === 'goto') return;

        if (updated.current && !willUnload && to?.url) {
            location.href = to.url.href;
        }
    });

    // The group's name as soon as it is known: from the list, then its own page.
    let groupName = $derived.by(() => {
        const id = page.params.id;
        const active = activeKimpayGlobal.kimpay;
        return active?.id === id ? active?.name : recentsStore.recentKimpays.find((k) => k.id === id)?.name;
    });
    let title = $derived(pageTitle($t, {
        route: page.route.id,
        group: groupName,
        status: page.error ? page.status : undefined,
    }));

    onMount(async () => {
        // Already on screen (app.html): the store follows.
        theme.init();
        const migrated = await storageService.migrate();

        // Writes queued offline in a previous session (app closed before
        // the connection came back): replay them now, once migrated.
        offlineStore.processPendingQueue();
        
        // Single entry point for recents init. Force reload if a data migration
        // just happened so the freshly-migrated Kimpays are picked up.
        // The session first: the account's list relies on it.
        auth.init();
        recentsStore.init(migrated);
        
        if ('serviceWorker' in navigator && import.meta.env.PROD) {
            // Opened offline: not reachable, the one in place goes on.
            navigator.serviceWorker.register('/service-worker.js').catch(() => {});
        }
    });

    // Back to the app: the groups created on my other devices.
    function onReturn() {
        if (document.visibilityState === 'visible') recentsStore.refresh();
    }

    // The home page and the menu say it: elsewhere, a word when it happens.
    onMount(() => auth.onExpire(() => {
        if (page.url.pathname !== '/') toasts.warning($t('session.expired.toast'));
    }));

    // Handle Magic Link OTP code
    let handledAuthParam = false;
    $effect(() => {
        if (handledAuthParam) return;

        const url = new URL(window.location.href);
        const code = url.searchParams.get('code');

        if (!code) return;
        // Ensure we only attempt the login once per page load, even if this
        // effect re-runs. Otherwise a second verify call could fail and show
        // a false "Invalid Link" error after a successful login.
        handledAuthParam = true;

        auth.loginWithOtp(code).then((success) => {
            if (success) {
                // Remove code from URL
                url.searchParams.delete('code');
                window.history.replaceState({}, '', url);
                afterLogin();
            } else {
                // Invalid or expired code
                url.searchParams.delete('code');
                window.history.replaceState({}, '', url);

                // Don't show the error if we're somehow already logged in.
                if (auth.isValid) return;

                modals.alert({
                    title: $t('auth.magic_link_error_title'),
                    message: $t('auth.magic_link_error_desc'),
                    variant: 'error'
                });
            }
        });
    });

    locale.subscribe((val) => {
        if (typeof document !== 'undefined') {
            document.documentElement.lang = val;
            // Installed from now on in that language (the first one: app.html).
            document.querySelector('link[rel="manifest"]')?.setAttribute('href', val === 'en' ? '/manifest.json' : `/manifest.${val}.json`);
        }
    });
</script>

<svelte:document onvisibilitychange={onReturn} />
<svelte:window onfocus={onReturn} />

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
    <link rel="alternate icon" href="/favicon.ico" />

    {#if title}
        <title>{title}</title>
    {/if}
    <meta name="description" content={$t('app.description')} />
    <meta name="author" content="Kimpay" />
    <!-- The home page only: the address of a group is enough to read and edit
         it (nginx.conf says the same to those that run no JS). -->
    {#if page.route.id === '/'}
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href="{page.url.origin}/" />
    {:else}
        <meta name="robots" content="noindex, nofollow" />
    {/if}
    <!-- Open Graph tags live in app.html: link previews are fetched without running JS. -->

    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="Kimpay" />
</svelte:head>

<!-- The body has the height of the screen, less the notch and the home bar
     (app.css). On paper, everything flows from page to page. -->
<div class="flex flex-col h-full overflow-hidden bg-background font-sans text-foreground selection:bg-primary/20 print:block print:h-auto print:overflow-visible">
	<!-- scroll-p*: what is focused or scrolled to stops clear of the bars that
	     stay on top (header, search) and below (tabs of phones). -->
	<main bind:this={mainEl} class="flex-1 flex flex-col overflow-y-auto scroll-pt-32 scroll-pb-24 wide:scroll-pb-6 print:block print:overflow-visible" style="scrollbar-gutter: stable;">
		{#if !isFormRoute}
			<SiteHeader />
		{/if}
		{@render children()}
	</main>

</div>

<Toast />
<InstallPrompt />
<GlobalModals />

