<script lang="ts">
    import { Mail, Send } from "@lucide/svelte";
    import { t } from '#lib/i18n.js';
    import { auth } from '#lib/stores/auth.svelte.js';
    import { activeKimpayGlobal } from '#lib/stores/activeKimpayGlobal.svelte.js';
    import { isValidEmail } from '#lib/utils/index.js';
    import { sendGroupLink } from '#lib/components/home/groupLinkMail.js';
    import { Button } from '#lib/components/ui/button/index.js';
    import { Input } from '#lib/components/ui/input/index.js';
    import { Label } from '#lib/components/ui/label/index.js';
    import FieldError from '#lib/components/ui/FieldError.svelte';

    /**
     * "Email it to me": the group's link sent to myself, the way back to it
     * from another device without an account. One line, its field once tapped.
     */
    let { kimpayId }: { kimpayId: string } = $props();

    let open = $state(false);
    let email = $state('');
    let error = $state('');
    let isSending = $state(false);

    function show() {
        email = auth.user?.email ?? '';
        open = true;
    }

    function focused(node: HTMLElement) {
        node.querySelector('input')?.focus();
    }

    async function send(e: SubmitEvent) {
        e.preventDefault();
        if (isSending) return;
        const to = email.trim();
        if (!isValidEmail(to)) {
            error = $t('error.email.invalid.message');
            return;
        }
        isSending = true;
        // Says itself whether it left, and offers to try again.
        await sendGroupLink({ kimpayId, email: to, creator: activeKimpayGlobal.myParticipant?.name ?? '' });
        isSending = false;
        open = false;
    }
</script>

{#if open}
    <form onsubmit={send} class="space-y-2" novalidate {@attach focused}>
        <Label for="email-me">{$t('share.email_me')}</Label>
        <div class="flex gap-2">
            <Input
                id="email-me"
                type="email"
                autocomplete="email"
                placeholder={$t('home.create.email_placeholder')}
                bind:value={email}
                oninput={() => (error = '')}
                aria-invalid={!!error}
                aria-describedby={error ? 'email-me-error' : undefined}
            />
            <Button type="submit" size="icon" class="shrink-0" loading={isSending} disabled={!email.trim()} aria-label={$t('share.email_send')} title={$t('share.email_send')}>
                {#if !isSending}<Send />{/if}
            </Button>
        </div>
        <FieldError id="email-me-error" message={error} />
    </form>
{:else}
    <Button variant="ghost" class="w-full text-muted-foreground" onclick={show}>
        <Mail />
        {$t('share.email_me')}
    </Button>
{/if}
