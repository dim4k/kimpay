import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { AVATAR_GRADIENTS, groupAvatarLooks, nameColor, nameInitials } from '../../src/lib/utils/avatar';

const people = (...names: string[]) => names.map((name, i) => ({ id: `p${i}`, name }));
const initialsOf = (looks: ReturnType<typeof groupAvatarLooks>) => [...looks.values()].map((l) => l.initials);

/** Contrast of white with a color of Tailwind's theme (given in oklch). */
function whiteOn(name: string): number {
    const theme = readFileSync(new URL('../../node_modules/tailwindcss/theme.css', import.meta.url), 'utf8');
    const [, l, c, h] = new RegExp(`--color-${name}: oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`).exec(theme)!.map(Number) as [number, number, number, number];
    const a = c * Math.cos((h * Math.PI) / 180);
    const b = c * Math.sin((h * Math.PI) / 180);
    const L = (l / 100 + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const M = (l / 100 - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const S = (l / 100 - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const channel = (x: number) => Math.min(1, Math.max(0, x));
    const luminance =
        0.2126 * channel(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S) +
        0.7152 * channel(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S) +
        0.0722 * channel(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
    return 1.05 / (luminance + 0.05);
}

describe('colors of the avatars', () => {
    it.each(AVATAR_GRADIENTS)('white letters read on %s', (gradient) => {
        const [, from, to] = /^from-(\S+) to-(\S+)$/.exec(gradient)!;
        expect(whiteOn(from!)).toBeGreaterThanOrEqual(4.5);
        expect(whiteOn(to!)).toBeGreaterThanOrEqual(4.5);
    });
});

describe('avatars of a group', () => {
    it('takes the first two letters of a name alone', () => {
        expect(nameInitials('Antoine')).toBe('AN');
        expect(nameInitials('José')).toBe('JO');
        expect(nameInitials(' A. Bé')).toBe('AB');
        expect(nameInitials('')).toBe('?');
        expect(initialsOf(groupAvatarLooks(people('Antoine', 'Laetitia', 'Tony')))).toEqual(['AN', 'LA', 'TO']);
    });

    it('tells apart names starting alike', () => {
        const looks = groupAvatarLooks(people('Antoine', 'Manon', 'Madleen', 'Mathieu'));
        expect(initialsOf(looks)).toEqual(['AN', 'MN', 'MD', 'MT']);
    });

    it('numbers the same name twice', () => {
        expect(initialsOf(groupAvatarLooks(people('Jo', 'Jo')))).toEqual(['J1', 'J2']);
        expect(new Set(initialsOf(groupAvatarLooks(people('Marie', 'Marie')))).size).toBe(2);
    });

    it('never gives a shared pair to a name that had it alone', () => {
        // "MN" is Mna's own: Manon (sharing "MA" with Mathieu) takes another.
        const looks = groupAvatarLooks(people('Mna', 'Manon', 'Mathieu'));
        expect(new Set(initialsOf(looks)).size).toBe(3);
        expect(looks.get('p0')!.initials).toBe('MN');
    });

    it('gives each member a color of their own while there are some left', () => {
        const names = ['Antoine', 'Laetitia', 'Tony', 'Manon', 'Madleen', 'Coralie', 'José', 'Mathieu'];
        const colors = [...groupAvatarLooks(people(...names)).values()].map((l) => l.color);
        expect(new Set(colors).size).toBe(AVATAR_GRADIENTS.length);
        // The first one keeps the color of its name.
        expect(colors[0]).toBe(nameColor('Antoine'));
    });

    it('keeps the looks of earlier members when someone is added', () => {
        const before = groupAvatarLooks(people('Antoine', 'Laetitia', 'Tony'));
        const after = groupAvatarLooks(people('Antoine', 'Laetitia', 'Tony', 'Coralie'));
        for (const id of before.keys()) expect(after.get(id)).toEqual(before.get(id));
    });
});
