import type { Participant } from '#lib/types.js';

/** Uses the group: picked this name on a device (me included), or has an account. */
export function hasJoined(participant: Pick<Participant, 'id' | 'joined' | 'user'>, myId: string | null): boolean {
    return !!participant.joined || !!participant.user || participant.id === myId;
}

/** The shares a member counts for in new expenses (1 unless set). */
export function defaultSharesOf(participant: Pick<Participant, 'default_shares'>): number {
    return participant.default_shares && participant.default_shares > 0 ? participant.default_shares : 1;
}

/**
 * The link opening the group as one of its members: their name is suggested
 * on arrival ("Are you Coralie?"), so they do not add themselves twice.
 */
export function personalInviteLink(groupLink: string, participantId: string): string {
    return `${groupLink}?as=${encodeURIComponent(participantId)}`;
}

/**
 * A link of the app as it is sent (copied, shared, in a QR code): it carries
 * the sender's language ("?l=fr"), for the preview messaging apps draw (see
 * nginx.conf; the app itself ignores it). English, the default, adds nothing.
 */
export function linkToSend(link: string, lang: string): string {
    if (!link || lang === 'en') return link;
    return `${link}${link.includes('?') ? '&' : '?'}l=${lang}`;
}

/** The names typed or pasted at once ("Léo, Coralie", one per line): one per member to add. */
export function splitNames(raw: string): string[] {
    return raw
        .split(/[,\r\n]+/)
        .map((name) => name.trim())
        .filter(Boolean);
}

/**
 * Names pasted one per line, in a one-line field: the browser would drop the
 * line breaks and glue the names together. Commas take their place.
 */
export function pasteNames(e: ClipboardEvent & { currentTarget: HTMLInputElement }): void {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!/[\r\n]/.test(text.trim())) return;
    e.preventDefault();
    const input = e.currentTarget;
    input.setRangeText(splitNames(text).join(', '), input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
}
