import { isKimpayId } from './id';

/** What an invite leads to: the group, and the member it was made for, if any. */
export interface Invite {
    id: string;
    as?: string;
}

// The end is checked too: a longer id is another one, not this one cut.
const LINK = /\/k\/([a-zA-Z0-9]{15})(?![a-zA-Z0-9])([^\s]*)/;

/**
 * Reads an invite typed, pasted or scanned: a group's link (alone or in the
 * middle of the message it came with), or its bare code. A member's own link
 * ("?as=ID") keeps who it was made for. Null when it is neither.
 */
export function parseInvite(text: string): Invite | null {
    const link = LINK.exec(text);
    if (link) {
        const as = /[?&]as=([a-zA-Z0-9]{15})(?![a-zA-Z0-9])/.exec(link[2]!)?.[1];
        return { id: link[1]!, ...(as && { as }) };
    }
    const code = text.trim();
    return isKimpayId(code) ? { id: code } : null;
}
