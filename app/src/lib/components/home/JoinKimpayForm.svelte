<script lang="ts">
    import { Button } from "#lib/components/ui/button/index.js";
    import { Input } from "#lib/components/ui/input/index.js";
    import { Label } from "#lib/components/ui/label/index.js";
    import { CloudOff, QrCode } from "@lucide/svelte";
    import { t } from '#lib/i18n.js';
    import { pb } from '#lib/pocketbase.js';
    import { offlineStore } from '#lib/stores/offline.svelte.js';
    import { getErrorMessage } from '#lib/utils/errors.js';
    import { parseInvite } from '#lib/utils/invite.js';
    import { goto } from '$app/navigation';
    import FieldError from '#lib/components/ui/FieldError.svelte';

    // Kept here while offline: the field comes back as it was left.
    let code = $state("");
    let joinError = $state("");
    let isLoading = $state(false);

    async function join() {
        if (!code.trim() || isLoading) return;
        const invite = parseInvite(code);
        if (!invite) {
            joinError = $t('home.join.error_not_found');
            return;
        }

        isLoading = true;
        joinError = "";
        try {
            // Validate existence first
            await pb.collection('kimpays').getOne(invite.id, { requestKey: null });
            // A member's own link: the group asks "Are you Coralie?" (see its layout).
            await goto(`/k/${invite.id}${invite.as ? `?as=${invite.as}` : ''}`);
        } catch (e) {
            joinError = (e as { status?: number }).status === 404 ? $t('home.join.error_not_found') : getErrorMessage(e, $t);
        } finally {
            isLoading = false;
        }
    }

    // The QR code reader is heavy and rarely used: loaded when it is opened.
    let Scanner = $state.raw<typeof import('#lib/components/ui/modals/ScannerModal.svelte').default | null>(null);
    let isScannerOpen = $state(false);
    let isScannerLoading = $state(false);

    async function openScanner() {
        joinError = "";
        isScannerLoading = true;
        try {
            Scanner ??= (await import('#lib/components/ui/modals/ScannerModal.svelte')).default;
            isScannerOpen = true;
        } catch (e) {
            console.error("Failed to load the scanner", e);
            joinError = getErrorMessage(e, $t);
        } finally {
            isScannerLoading = false;
        }
    }

    function handleScan(decodedText: string) {
        isScannerOpen = false;
        if (!parseInvite(decodedText)) {
            joinError = $t('join.invalid_qr');
            return;
        }
        code = decodedText;
        join(); // Auto join
    }
</script>

{#if offlineStore.isOffline}
    <p class="flex items-center gap-3 text-sm text-muted-foreground">
        <CloudOff class="h-5 w-5 shrink-0" />
        <span>{$t('home.offline.desc')}</span>
    </p>
{:else}
    <div class="space-y-2">
        <Label for="join-code">{$t('home.join.label')}</Label>
        <div class="flex gap-2">
            <Input
                id="join-code"
                bind:value={code}
                placeholder={$t('home.join.placeholder')}
                class={joinError ? 'border-destructive focus-visible:ring-destructive' : ''}
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                enterkeyhint="go"
                aria-invalid={!!joinError}
                aria-describedby={joinError ? 'join-code-error' : undefined}
                oninput={() => joinError = ""}
                onkeydown={(e) => e.key === 'Enter' && join()}
            />
            <Button
                variant="outline"
                size="icon"
                class="shrink-0"
                onclick={openScanner}
                loading={isScannerLoading}
                aria-label={$t('join.scan_qr')}
                title={$t('join.scan_qr')}
            >
                {#if !isScannerLoading}<QrCode />{/if}
            </Button>
        </div>
        <FieldError id="join-code-error" message={joinError} />
        <Button onclick={join} class="w-full" size="lg" loading={isLoading} disabled={!code.trim()}>
            {$t('home.join.button')}
        </Button>
    </div>
{/if}

{#if Scanner && isScannerOpen}
    <Scanner isOpen={true} onScan={handleScan} onClose={() => isScannerOpen = false} />
{/if}
