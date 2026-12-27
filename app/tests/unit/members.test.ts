import { describe, it, expect } from 'vitest';
import { linkToSend, personalInviteLink, splitNames } from '../../src/lib/utils/members';
import { parseInvite } from '../../src/lib/utils/invite';

const link = 'https://app.kimpay.io/k/abcdefghijklmno';

describe('names typed at once', () => {
    it('cuts at commas and line breaks', () => {
        expect(splitNames('Léa, Tom,Inès')).toEqual(['Léa', 'Tom', 'Inès']);
        expect(splitNames('Léa\r\nTom\nInès')).toEqual(['Léa', 'Tom', 'Inès']);
    });

    it('keeps a name of several words, whole', () => {
        expect(splitNames('  Marie Claire ')).toEqual(['Marie Claire']);
        expect(splitNames('x'.repeat(40))).toEqual(['x'.repeat(40)]);
    });

    it('drops the empty ones', () => {
        expect(splitNames(' , Léa,, \n')).toEqual(['Léa']);
        expect(splitNames(' ')).toEqual([]);
    });
});

describe('links sent', () => {
    it("carry the sender's language, except English", () => {
        expect(linkToSend(link, 'fr')).toBe(`${link}?l=fr`);
        expect(linkToSend(link, 'en')).toBe(link);
        expect(linkToSend('', 'fr')).toBe('');
    });

    it("keep who a member's own link is for", () => {
        const personal = linkToSend(personalInviteLink(link, 'p23456789012345'), 'de');
        expect(personal).toBe(`${link}?as=p23456789012345&l=de`);
        expect(parseInvite(personal)).toEqual({ id: 'abcdefghijklmno', as: 'p23456789012345' });
        expect(parseInvite(linkToSend(link, 'pt'))).toEqual({ id: 'abcdefghijklmno' });
    });
});
