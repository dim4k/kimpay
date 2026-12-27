import { describe, it, expect } from 'vitest';
import { parseInvite } from '../../src/lib/utils/invite';
import { personalInviteLink } from '../../src/lib/utils/members';

const ID = 'abc123def456ghi';
const LEO = 'leo000000000001';

describe('utils/invite', () => {
    it('reads the link of a group', () => {
        expect(parseInvite(`https://app.kimpay.test/k/${ID}`)).toEqual({ id: ID });
        expect(parseInvite(`https://app.kimpay.test/k/${ID}/balance`)).toEqual({ id: ID });
        expect(parseInvite(`https://app.kimpay.test/k/${ID}?l=fr`)).toEqual({ id: ID });
    });

    it("keeps who a member's own link was made for", () => {
        expect(parseInvite(personalInviteLink(`https://app.kimpay.test/k/${ID}`, LEO))).toEqual({ id: ID, as: LEO });
        expect(parseInvite(`https://app.kimpay.test/k/${ID}?l=fr&as=${LEO}`)).toEqual({ id: ID, as: LEO });
        expect(parseInvite(`https://app.kimpay.test/k/${ID}?as=${LEO}&l=fr`)).toEqual({ id: ID, as: LEO });
    });

    it('drops a name it cannot read, not the group', () => {
        expect(parseInvite(`https://app.kimpay.test/k/${ID}?as=`)).toEqual({ id: ID });
        expect(parseInvite(`https://app.kimpay.test/k/${ID}?as=${LEO}extra`)).toEqual({ id: ID });
    });

    it('finds the link in the message it came with', () => {
        expect(parseInvite(`Join my Kimpay!\nhttps://app.kimpay.test/k/${ID}?as=${LEO} see you as=nobody`)).toEqual({ id: ID, as: LEO });
        expect(parseInvite(`Here: https://app.kimpay.test/k/${ID}.`)).toEqual({ id: ID });
    });

    it('reads a bare code, spaces around it included', () => {
        expect(parseInvite(ID)).toEqual({ id: ID });
        expect(parseInvite(`  ${ID}\n`)).toEqual({ id: ID });
    });

    it('refuses anything else', () => {
        for (const text of ['', '   ', 'abc', `${ID}x`, `https://app.kimpay.test/k/${ID}x`, 'https://example.com/']) {
            expect(parseInvite(text)).toBeNull();
        }
    });
});
