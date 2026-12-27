import { get } from 'svelte/store';
import { pb } from '#lib/pocketbase.js';
import { locale, t } from '#lib/i18n.js';
import { offlineStore } from '#lib/stores/offline.svelte.js';
import { toasts } from '#lib/stores/toasts.svelte.js';

interface GroupLinkMail {
    kimpayId: string;
    email: string;
    creator: string;
}

/**
 * Sends the link of a group just created to its creator, and says whether it
 * left: without an account, that e-mail may be the only way back. Never
 * rejects: the group is there either way.
 */
export async function sendGroupLink(mail: GroupLinkMail): Promise<void> {
    const translate = get(t);
    const notSent = (message: string) =>
        toasts.add(message, 'error', 8000, { label: translate('common.retry'), run: () => sendGroupLink(mail) });

    if (offlineStore.isOffline) {
        notSent(translate('home.create.email_offline'));
        return;
    }
    try {
        await pb.send('/api/kimpay/share', {
            method: 'POST',
            body: {
                email: mail.email,
                url: `${window.location.origin}/k/${mail.kimpayId}`,
                locale: get(locale),
                creator: mail.creator,
            },
            requestKey: null,
        });
        toasts.success(translate('home.create.email_sent', { email: mail.email }));
    } catch (e) {
        console.error('Failed to send the link of the group', e);
        const tooMany = (e as { status?: number }).status === 429;
        notSent(translate(tooMany ? 'home.recover.too_many' : 'home.create.email_failed'));
    }
}
