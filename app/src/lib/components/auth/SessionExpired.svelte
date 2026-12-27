<script lang="ts">
    import { KeyRound } from "@lucide/svelte";
    import { t } from '#lib/i18n.js';
    import { Button } from "#lib/components/ui/button/index.js";
    import { auth } from '#lib/stores/auth.svelte.js';
    import { modals } from '#lib/stores/modals.svelte.js';

    /** Before opening the login form (e.g. to close the menu it is shown in). */
    let { onLogin }: { onLogin?: () => void } = $props();
</script>

<!-- The session ran out: said, with the way back in. An account stays optional. -->
{#if auth.expired}
    <div class="space-y-3 rounded-card bg-warning-soft p-4" role="status" data-testid="session-expired">
        <div class="flex items-start gap-3 text-warning">
            <KeyRound class="mt-0.5 h-5 w-5 shrink-0" />
            <div class="min-w-0 text-sm">
                <p class="font-semibold">{$t('session.expired.title')}</p>
                <p>{$t('session.expired.desc')}</p>
            </div>
        </div>
        <div class="flex flex-wrap gap-2">
            <Button size="sm" onclick={() => { onLogin?.(); modals.login(); }}>{$t('session.expired.login')}</Button>
            <Button size="sm" variant="ghost" onclick={() => auth.dismissExpired()}>{$t('session.expired.guest')}</Button>
        </div>
    </div>
{/if}
