<script lang="ts">
    import { AlertTriangle } from "@lucide/svelte";
    import { t } from '#lib/i18n.js';
    import { offlineStore } from '#lib/stores/offline.svelte.js';

    /**
     * Shown only while offline, to explain what is limited on this page; or
     * that Kimpay does not answer, when the network itself works.
     */
    let { message }: { message: string } = $props();
</script>

{#if offlineStore.isOffline}
    <div class="flex items-center gap-3 rounded-card bg-warning-soft p-4 text-warning" role="status">
        <AlertTriangle class="h-5 w-5 shrink-0" />
        <p class="text-sm font-medium">{offlineStore.serverDown ? $t('offline.server_down') : message}</p>
    </div>
{/if}
