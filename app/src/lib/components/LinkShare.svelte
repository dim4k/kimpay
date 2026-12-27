<script lang="ts">
    import { Check, Copy, Link, LoaderCircle, Share2 } from "@lucide/svelte";
    import QRCode from 'qrcode';
    import { t, locale } from '#lib/i18n.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { toasts } from '#lib/stores/toasts.svelte.js';
    import { linkToSend } from '#lib/utils/members.js';
    import { canShareNatively, copyLink as copy, shareNatively } from '#lib/utils/share.js';

    /**
     * A link to give: the phone's share sheet, the link to copy, and its QR
     * code for someone next to you. In the invitation and read-only link sheets.
     */
    interface Props {
        link: string;
        /** What the share sheet sends with the link */
        shareTitle: string;
        shareText?: string;
        qrAlt: string;
    }

    let { link, shareTitle, shareText, qrAlt }: Props = $props();

    // With the sender's language, for its preview (shown without it, shorter).
    let sent = $derived(linkToSend(link, $locale));

    let copied = $state(false);
    let qrDataUrl = $state<string | null>(null);
    let canShare = canShareNatively();

    // Dark modules on white: drawn on a white tile in both themes, which
    // is what phone cameras read best.
    $effect(() => {
        if (!sent) return;
        QRCode.toDataURL(sent, { width: 300, margin: 1, color: { dark: '#1e293b', light: '#ffffff' } })
            .then((url) => (qrDataUrl = url))
            .catch((err) => console.error("QR Generation failed", err));
    });

    async function copyLink() {
        if (!(await copy(sent))) {
            toasts.error($t('share.copy_error'));
            return;
        }
        toasts.success($t('share.copy_success'));
        copied = true;
        setTimeout(() => (copied = false), 2000);
    }

    function shareNative() {
        return shareNatively({ title: shareTitle, ...(shareText && { text: shareText }), url: sent });
    }
</script>

{#if canShare}
    <Button size="lg" class="w-full" onclick={shareNative}>
        <Share2 class="size-5!" />
        {$t('share.invite_button')}
    </Button>
{/if}

<div class="flex items-center gap-2 rounded-control bg-muted py-1 pl-3 pr-1">
    <Link class="h-4 w-4 shrink-0 text-muted-foreground" />
    <span class="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground">{link}</span>
    <Button size="sm" variant={canShare ? 'soft' : 'default'} onclick={copyLink}>
        {#if copied}
            <Check />
            {$t('share.copy_success')}
        {:else}
            <Copy />
            {$t('share.copy_button')}
        {/if}
    </Button>
</div>

<div class="flex flex-col items-center gap-3">
    <div class="rounded-control bg-white p-2">
        {#if qrDataUrl}
            <img src={qrDataUrl} alt={qrAlt} class="h-44 w-44" />
        {:else}
            <div class="flex h-44 w-44 items-center justify-center text-muted-foreground">
                <LoaderCircle class="h-8 w-8 animate-spin" />
            </div>
        {/if}
    </div>
    <p class="text-center text-sm text-muted-foreground">{$t('share.qr_desc')}</p>
</div>
