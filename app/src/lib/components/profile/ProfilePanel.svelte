<script lang="ts">
    import { Bug, Camera, Coins, Download, Eye, Languages, LoaderCircle, LogOut, Pencil, Sun, UserPlus, Wallet } from "@lucide/svelte";
    import { slide } from '#lib/transitions.js';
    import { page } from '$app/state';
    import { t, locale, LOCALE_NAMES } from '#lib/i18n.js';
    import { theme, type ThemeChoice } from '#lib/theme.js';
    import SessionExpired from '#lib/components/auth/SessionExpired.svelte';
    import { auth } from '#lib/stores/auth.svelte.js';
    import { activeKimpayGlobal } from '#lib/stores/activeKimpayGlobal.svelte.js';
    import { installStore } from '#lib/stores/install.svelte.js';
    import { modals } from '#lib/stores/modals.svelte.js';
    import { offlineStore } from '#lib/stores/offline.svelte.js';
    import { toasts } from '#lib/stores/toasts.svelte.js';
    import { profileStore, hasHandles } from '#lib/stores/profile.svelte.js';
    import { userService } from '#lib/services/user.js';
    import { lighterPhoto } from '#lib/services/ocr.js';
    import { DEFAULT_CURRENCY } from '#lib/services/currency.js';
    import { DEFAULT_GROUP_ICON, NAME_MAX_LENGTH } from '#lib/constants.js';
    import { getErrorMessage } from '#lib/utils/errors.js';
    import { haptic } from '#lib/utils/haptic.js';
    import { confirmUnsaved } from '#lib/unsaved.js';
    import Avatar from '#lib/components/ui/Avatar.svelte';
    import ListGroup from '#lib/components/ui/ListGroup.svelte';
    import ListRow from '#lib/components/ui/ListRow.svelte';
    import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
    import CurrencySelect from '#lib/components/ui/CurrencySelect.svelte';
    import Switch from '#lib/components/ui/Switch.svelte';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import ModalHeader from '#lib/components/ui/modals/ModalHeader.svelte';
    import PaymentHandlesSheet from './PaymentHandlesSheet.svelte';
    import ChoiceSheet from '#lib/components/ui/ChoiceSheet.svelte';

    interface Props {
        /** Close the sheet (before opening another dialog) */
        onClose: () => void;
    }

    let { onClose }: Props = $props();

    // Inside a group: who I am there.
    let inGroup = $derived(page.url.pathname.startsWith('/k/'));
    let kimpay = $derived(inGroup ? activeKimpayGlobal.kimpay : null);
    let me = $derived(inGroup ? activeKimpayGlobal.myParticipant : null);

    // With an account, the account is who I am (one name, one photo, shared
    // by the groups I joined); otherwise who I am in this group.
    let name = $derived(auth.user ? auth.user.name || auth.user.email : me?.name ?? $t('profile.guest'));
    let photoRecord = $derived(auth.user ? (auth.user.avatar ? auth.user : me) : me);
    let canChangePhoto = $derived(!offlineStore.isOffline && (!!auth.user || !!me));

    let handlesSummary = $derived(
        [profileStore.handles.paypal && 'PayPal', profileStore.handles.revolut && 'Revolut'].filter(Boolean).join(', ')
    );
    let shownHere = $derived(hasHandles(me));

    let isPaymentOpen = $state(false);
    let showAfterSave = $state(false);
    let isLangOpen = $state(false);
    let isUpdatingShown = $state(false);
    let fileInput = $state<HTMLInputElement | null>(null);

    function openPayment(thenShow = false) {
        showAfterSave = thenShow;
        isPaymentOpen = true;
    }

    // Only an account can show payment links in a group: anyone with the
    // link could change a guest's (see the participants' updateRule). So a
    // guest has nothing to enter them for.
    function editPayment() {
        if (!auth.user) {
            onClose();
            modals.register({ description: $t('profile.payment.needs_account') });
            return;
        }
        openPayment();
    }

    async function setShown(show: boolean) {
        if (show && !profileStore.hasHandles) {
            openPayment(true);
            return;
        }
        isUpdatingShown = true;
        try {
            await profileStore.showInActiveGroup(show);
            toasts.success(show ? $t('profile.payment.shown') : $t('profile.payment.hidden'));
        } catch (e) {
            console.error("Failed to update shown payment handles", e);
            toasts.error(getErrorMessage(e, $t));
        } finally {
            isUpdatingShown = false;
        }
    }

    async function afterPaymentSaved() {
        if (showAfterSave && inGroup && me && profileStore.hasHandles) await setShown(true);
        showAfterSave = false;
    }

    function changeIdentity() {
        const kimpayId = kimpay?.id;
        if (kimpayId) requestClose(() => modals.identity({ kimpayId }));
    }

    let isSavingPhoto = $state(false);

    /** A face shown at 64 px at most needs no more. */
    const AVATAR_MAX_KB = 300;

    async function changeAvatar(e: Event) {
        const input = e.target as HTMLInputElement;
        const picked = input.files?.[0];
        input.value = '';
        if (!picked) return;
        isSavingPhoto = true;
        try {
            const file = await lighterPhoto(picked, AVATAR_MAX_KB);
            // The account photo is copied to the groups' participants by the server.
            if (auth.user) auth.setUser(await userService.updateAvatar(auth.user.id, file));
            else await activeKimpayGlobal.instance?.updateMyAvatar(file);
            toasts.success($t('toast.avatar_updated'));
            haptic('light');
        } catch (err) {
            console.error("Failed to update avatar", err);
            toasts.error($t('toast.avatar_update_failed'));
        } finally {
            isSavingPhoto = false;
        }
    }

    function removeAvatar() {
        modals.confirm({
            title: $t('user_settings.avatar.remove_confirm_title'),
            description: $t('user_settings.avatar.remove_confirm_desc'),
            confirmText: $t('user_settings.avatar.remove'),
            variant: 'destructive',
            onConfirm: async () => {
                if (!auth.user) return;
                auth.setUser(await userService.removeAvatar(auth.user.id));
                if (!nameChanged) isEditingAccount = false;
            },
        });
    }

    // Account name, edited in place
    let isEditingAccount = $state(false);
    let accountName = $state('');
    let isSavingName = $state(false);
    let nameChanged = $derived(isEditingAccount && accountName.trim() !== (auth.user?.name ?? ''));

    function editAccount() {
        accountName = auth.user?.name ?? '';
        isEditingAccount = true;
    }

    /**
     * Leaves the panel (for `then`, another dialog, if any): asked first when
     * the name typed is not saved. Exported for the sheet around it.
     */
    export function requestClose(then?: () => void) {
        const leave = () => {
            onClose();
            then?.();
        };
        if (!nameChanged || isSavingName) return leave();
        confirmUnsaved({
            save: accountName.trim() ? async () => { if (await saveName()) leave(); } : undefined,
            discard: leave,
        });
    }

    async function saveName(): Promise<boolean> {
        if (!auth.user || !accountName.trim() || isSavingName) return false;
        isSavingName = true;
        try {
            auth.setUser(await userService.updatePreferences(auth.user.id, { name: accountName.trim() }));
            isEditingAccount = false;
            toasts.success($t('common.saved'));
            return true;
        } catch (e) {
            console.error('Failed to save name', e);
            toasts.error(getErrorMessage(e, $t));
            return false;
        } finally {
            isSavingName = false;
        }
    }

    async function saveCurrency(code: string) {
        if (!auth.user) return;
        try {
            auth.setUser(await userService.updatePreferences(auth.user.id, { currency: code }));
        } catch (e) {
            console.error('Failed to save currency preference', e);
            toasts.error(getErrorMessage(e, $t));
        }
    }

    const themeChoice = theme.choice;
    let themeOptions = $derived<{ value: ThemeChoice; label: string }[]>([
        { value: 'light', label: $t('menu.theme.light') },
        { value: 'system', label: $t('menu.theme.system') },
        { value: 'dark', label: $t('menu.theme.dark') },
    ]);
</script>

<div class="space-y-4">
    <!-- Who I am: the account (one photo, one name), and who I am in this group -->
    <div class="space-y-3">
        <!-- Text enlarged a lot: the name goes under the photo. -->
        <div class="flex flex-wrap items-center gap-3">
            <div class="group relative shrink-0">
                <Avatar name={name} record={photoRecord} class="h-12 w-12 text-base" />
                {#if canChangePhoto}
                    <button
                        class="group/photo absolute inset-0 rounded-full"
                        onclick={() => fileInput?.click()}
                        disabled={isSavingPhoto}
                        aria-label={$t('user_settings.avatar.change')}
                    >
                        <!-- With a mouse: over the photo, on hover / focus. To a finger: a badge, always. -->
                        <span class="absolute inset-0 items-center justify-center rounded-full bg-black/40 transition-opacity {isSavingPhoto ? 'flex' : 'hidden opacity-0 group-hover:opacity-100 group-focus-visible/photo:opacity-100 pointer-fine:flex'}">
                            {#if isSavingPhoto}
                                <LoaderCircle class="h-5 w-5 animate-spin text-white" />
                            {:else}
                                <Camera class="h-5 w-5 text-white" />
                            {/if}
                        </span>
                        {#if !isSavingPhoto}
                            <span class="absolute -bottom-1 -right-1 flex h-5.5 w-5.5 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground pointer-fine:hidden">
                                <Camera class="h-3 w-3" />
                            </span>
                        {/if}
                    </button>
                    <input type="file" accept="image/*" class="hidden" bind:this={fileInput} onchange={changeAvatar} />
                {/if}
            </div>
            <div class="min-w-0 flex-1 basis-40">
                <ModalHeader
                    title={name}
                    description={auth.user ? auth.user.email : !kimpay ? $t('profile.guest_desc') : undefined}
                    align="start"
                    onClose={() => requestClose()}
                    actions={auth.user && !isEditingAccount && !offlineStore.isOffline ? editAction : undefined}
                />
                {#snippet editAction()}
                    <Button variant="ghost" size="icon" class="text-muted-foreground" onclick={editAccount} aria-label={$t('profile.edit_account')} title={$t('profile.edit_account')}>
                        <Pencil />
                    </Button>
                {/snippet}
            </div>
        </div>

        {#if isEditingAccount}
            <div class="space-y-3 rounded-card border bg-card p-3" transition:slide={{ duration: 150 }}>
                <div class="space-y-2">
                    <Label for="account-name">{$t('user_settings.account.name')}</Label>
                    <Input id="account-name" bind:value={accountName} maxlength={NAME_MAX_LENGTH} placeholder={$t('user_settings.account.name_placeholder')} autocomplete="name" enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && saveName()} />
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    {#if auth.user?.avatar}
                        <Button variant="ghost-destructive" size="sm" onclick={removeAvatar}>{$t('profile.remove_photo')}</Button>
                    {/if}
                    <span class="flex-1"></span>
                    <Button variant="secondary" size="sm" onclick={() => isEditingAccount = false}>{$t('common.cancel')}</Button>
                    <Button size="sm" onclick={saveName} loading={isSavingName} disabled={!accountName.trim()}>{$t('common.save')}</Button>
                </div>
            </div>
        {/if}

        {#if kimpay}
            <div class="flex flex-wrap items-center gap-x-2 rounded-control bg-muted/60 px-3 py-2 text-sm">
                <span class="min-w-0 truncate text-muted-foreground">
                    {me && auth.user
                        ? $t('profile.here_as', { name: me.name, group: `${kimpay.icon || DEFAULT_GROUP_ICON} ${kimpay.name}` })
                        : $t('profile.in_group', { name: `${kimpay.icon || DEFAULT_GROUP_ICON} ${kimpay.name}` })}
                </span>
                {#if !offlineStore.isOffline}
                    <button onclick={changeIdentity} class="-my-2.5 -mr-2 ml-auto px-2 py-2.5 font-semibold text-primary hover:underline">
                        {me ? $t('profile.not_me') : $t('identity.title')}
                    </button>
                {/if}
            </div>
        {/if}
    </div>

    {#if auth.expired}
        <SessionExpired onLogin={onClose} />
    {:else if !auth.user}
        <div class="flex flex-wrap gap-2">
            <Button size="sm" class="flex-1" onclick={() => { onClose(); modals.register({}); }}>
                <UserPlus />
                {$t('register.button')}
            </Button>
            <Button size="sm" variant="secondary" class="flex-1" onclick={() => { onClose(); modals.login(); }}>
                {$t('login_help.button')}
            </Button>
        </div>
    {/if}

    <!-- Me, in all my groups (and here) -->
    <ListGroup>
        {#if me && auth.user && !offlineStore.isOffline}
            <ListRow icon={Eye} title={$t('profile.payment.show_here')} subtitle={profileStore.hasHandles ? handlesSummary : $t('profile.payment.add_first')}>
                {#snippet trailing()}
                    <Switch checked={shownHere} label={$t('profile.payment.show_here')} onchange={setShown} disabled={isUpdatingShown} />
                {/snippet}
            </ListRow>
        {/if}
        <ListRow icon={Wallet} title={$t('settings.payment.title')} value={handlesSummary || $t('settings.payment.none')} onclick={editPayment} disabled={offlineStore.isOffline} />
        {#if auth.user}
            <ListRow icon={Coins} title={$t('user_settings.currency.title')}>
                {#snippet trailing()}
                    <CurrencySelect size="sm" value={auth.user?.preferred_currency || DEFAULT_CURRENCY} onchange={saveCurrency} />
                {/snippet}
            </ListRow>
        {/if}
    </ListGroup>

    <!-- This device -->
    <ListGroup>
        <ListRow icon={Sun} title={$t('menu.theme')}>
            {#snippet trailing()}
                <SegmentedControl options={themeOptions} value={$themeChoice} label={$t('menu.theme')} onchange={theme.choose} fit class="w-42 gap-0 min-[24rem]:w-48 min-[24rem]:gap-1" />
            {/snippet}
        </ListRow>
        <ListRow icon={Languages} title={$t('menu.language')} value={LOCALE_NAMES[$locale] ?? $locale} onclick={() => isLangOpen = true} />
        {#if !installStore.isStandalone && (installStore.canInstall || installStore.isIOS)}
            <ListRow icon={Download} title={$t('settings.install.button')} onclick={() => installStore.install()} />
        {/if}
        {#if !offlineStore.isOffline}
            <ListRow icon={Bug} title={$t('settings.bug_report.title')} href="https://github.com/dim4k/kimpay/issues" external />
        {/if}
    </ListGroup>

    {#if auth.user}
        <ListGroup>
            <ListRow icon={LogOut} tone="danger" title={$t('auth.logout')} onclick={() => requestClose(() => modals.logout())} />
        </ListGroup>
    {/if}

    <p class="text-center text-xs text-muted-foreground">Kimpay v{__APP_VERSION__}</p>
</div>

<ChoiceSheet
    isOpen={isLangOpen}
    title={$t('menu.language')}
    choices={Object.entries(LOCALE_NAMES).map(([code, label]) => ({ value: code, label, lang: code }))}
    value={$locale}
    onselect={(code) => locale.set(code)}
    onClose={() => isLangOpen = false}
/>

<PaymentHandlesSheet isOpen={isPaymentOpen} onClose={() => isPaymentOpen = false} onSaved={afterPaymentSaved} />
