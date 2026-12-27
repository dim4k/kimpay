import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';

const { pb, offlineStore } = vi.hoisted(() => ({ pb: { send: vi.fn() }, offlineStore: { isOffline: false } }));
vi.mock('#lib/pocketbase.js', () => ({ pb }));
vi.mock('#lib/stores/offline.svelte.js', () => ({ offlineStore }));

import { linkErrorKey } from '../../src/lib/components/auth/linkError';
import { sendGroupLink } from '../../src/lib/components/home/groupLinkMail';
import { locale } from '../../src/lib/i18n';
import { toasts } from '../../src/lib/stores/toasts.svelte';

const mail = { kimpayId: 'abc123def456ghi', email: 'lea@example.com', creator: 'Léa' };
const shown = () => get(toasts).map(({ message, type, action }) => ({ message, type, action: action?.label }));

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', { location: { origin: 'https://app.kimpay.test' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    pb.send.mockReset();
    offlineStore.isOffline = false;
    locale.set('en');
    get(toasts).forEach((toast) => toasts.remove(toast.id));
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('home/groupLinkMail', () => {
    it('says the link was sent, and where', async () => {
        pb.send.mockResolvedValue({ success: true });
        await sendGroupLink(mail);
        expect(pb.send).toHaveBeenCalledWith('/api/kimpay/share', expect.objectContaining({
            body: { email: 'lea@example.com', url: 'https://app.kimpay.test/k/abc123def456ghi', locale: 'en', creator: 'Léa' },
        }));
        expect(shown()).toEqual([{ message: 'Link sent to lea@example.com', type: 'success', action: undefined }]);
    });

    it('offers to try again when it failed, which sends it', async () => {
        pb.send.mockRejectedValueOnce({ status: 502 }).mockResolvedValueOnce({ success: true });
        await sendGroupLink(mail);
        expect(shown()).toEqual([{ message: 'The email could not be sent', type: 'error', action: 'Try again' }]);

        get(toasts)[0]!.action!.run();
        await vi.waitFor(() => expect(pb.send).toHaveBeenCalledTimes(2));
        expect(shown().at(-1)!.message).toBe('Link sent to lea@example.com');
    });

    it('says it did not leave while offline', async () => {
        offlineStore.isOffline = true;
        await sendGroupLink(mail);
        expect(pb.send).not.toHaveBeenCalled();
        expect(shown()).toEqual([{ message: "You're offline: the email was not sent", type: 'error', action: 'Try again' }]);
    });
});

describe('auth/linkError', () => {
    it('tells too many requests and no network from a failure', () => {
        expect(linkErrorKey({ status: 429 })).toBe('home.recover.too_many');
        expect(linkErrorKey({ status: 0 })).toBe('error.network');
        expect(linkErrorKey({ status: 500 })).toBe('home.recover.error');
    });
});
