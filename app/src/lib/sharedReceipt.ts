/**
 * A photo shared to the installed app (the phone's Share menu): the service
 * worker receives it, and keeps it here until the page opens and takes it.
 * Imported by both sides, so nothing but the browser's cache in this file.
 *
 * Its own cache: the app's files are cleared at each new version.
 */
export const SHARED_RECEIPT_CACHE = 'shared-receipt';
/** Where the manifests send it (share_target in static/manifest*.json) */
export const SHARED_RECEIPT_PATH = '/shortcut/scan';
const KEY = '/shared-receipt';

/** Keeps the first photo of a share; false when there is none. */
export async function keepSharedReceipt(form: FormData): Promise<boolean> {
    const file = form.getAll('receipt').find((entry): entry is File => entry instanceof File && entry.size > 0);
    if (!file || !file.type.startsWith('image/')) return false;
    const cache = await caches.open(SHARED_RECEIPT_CACHE);
    await cache.put(
        KEY,
        new Response(file, { headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) } }),
    );
    return true;
}

/** The photo waiting, once: it is deleted as soon as it is read. */
export async function takeSharedReceipt(): Promise<File | null> {
    try {
        const cache = await caches.open(SHARED_RECEIPT_CACHE);
        const response = await cache.match(KEY);
        if (!response) return null;
        const blob = await response.blob();
        await cache.delete(KEY);
        const name = decodeURIComponent(response.headers.get('X-File-Name') ?? '') || 'receipt';
        return new File([blob], name, { type: response.headers.get('Content-Type') ?? blob.type });
    } catch {
        return null; // No storage here (private window...): nothing was shared either
    }
}
