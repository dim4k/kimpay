<script lang="ts">
    import { Input } from "#lib/components/ui/input/index.js";
    import { Button } from "#lib/components/ui/button/index.js";
    import { Label } from "#lib/components/ui/label/index.js";
    import { t, locale, type TranslationKey } from '#lib/i18n.js';
    import { auth } from '#lib/stores/auth.svelte.js';
    import { Mail } from "@lucide/svelte";
    import Notice from '#lib/components/ui/Notice.svelte';
    import FieldError from '#lib/components/ui/FieldError.svelte';
    import { isValidEmail } from '#lib/utils/index.js';
    import { linkErrorKey } from './linkError.js';

    interface Props {
        buttonTextKey?: TranslationKey;
        successCallback?: () => void;
    }

    let { buttonTextKey = 'home.recover.button', successCallback }: Props = $props();

    // Shown on the home page and in the login dialog over it.
    const id = $props.id();

    // Logging back in: the account this device used.
    let email = $state(auth.expiredEmail ?? "");
    let isLoading = $state(false);
    let error = $state("");
    let success = $state(false);

    async function handleSubmit(e: Event) {
        e.preventDefault();
        if (isLoading || !email.trim()) return;
        if (!isValidEmail(email.trim())) {
            error = $t('error.email.invalid.message');
            return;
        }

        isLoading = true;
        error = "";
        success = false;

        try {
            await auth.requestMagicLink(email.trim(), $locale);
            success = true;
            email = ""; 
            successCallback?.();
        } catch (e) {
            // The endpoint always responds 200 for valid requests (to avoid
            // email enumeration), so any error here is a genuine failure.
            console.error(e);
            error = $t(linkErrorKey(e));
        } finally {
            isLoading = false;
        }
    }
</script>

{#if success}
    <div class="space-y-2">
        <Notice title={$t('home.recover.success_title')} description={$t('home.recover.success_desc')} />
        <!-- Only accounts get the email (whether one exists is not told). -->
        <p class="px-1 text-xs text-muted-foreground">{$t('home.recover.no_account')}</p>
    </div>
{:else}
    <form onsubmit={handleSubmit} novalidate class="space-y-3">
        <div class="space-y-2">
            <Label for="{id}-email">{$t('register.email_label')}</Label>
            <div class="relative">
                <Mail class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                    id="{id}-email"
                    type="email"
                    placeholder={$t('register.email_placeholder')}
                    bind:value={email}
                    autocomplete="email"
                    enterkeyhint="done"
                    oninput={() => error = ""}
                    aria-invalid={!!error}
                    aria-describedby={error ? `${id}-error` : undefined}
                    class="pl-9"
                    required
                />
            </div>

            <FieldError id="{id}-error" message={error} />
        </div>

        <Button type="submit" class="w-full" loading={isLoading} disabled={!email.trim()}>
            {$t(buttonTextKey)}
        </Button>
    </form>
{/if}
