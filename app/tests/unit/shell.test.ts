import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { en } from '../../src/lib/locales/en';
import { fr } from '../../src/lib/locales/fr';
import { pageTitle } from '../../src/lib/pageTitle';
import type { TranslationKey } from '../../src/lib/i18n';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const LANGS = ['en', 'fr', 'de', 'es', 'pt'];

describe('nginx.conf, the link previews', () => {
    const html = read('src/app.html');
    const conf = read('nginx.conf');
    /** The entries of a `map ... $name { key value; }` */
    const map = (name: string): Record<string, string> => {
        const body = new RegExp(`map [^\\n]+ \\$${name} \\{([^}]*)\\}`).exec(conf)![1]!;
        return Object.fromEntries([...body.matchAll(/^\s*(\S+)\s+"?(.*?)"?;$/gm)].map(([, key, value]) => [key!, value!]));
    };

    it('replaces texts found in app.html, once each', () => {
        const searched = [...conf.matchAll(/sub_filter '([^']+)'/g)].map(([, text]) => text!);
        expect(searched).toHaveLength(4);
        for (const text of searched) expect(html.split(text)).toHaveLength(2);
    });

    it('has every text and picture in the five languages, invitation or not', () => {
        for (const lang of LANGS.slice(1)) {
            expect(map('preview_title')[lang]).toBeTruthy();
            expect(map('preview_alt')[lang]).toBeTruthy();
        }
        const pages = ['home', 'invite'].flatMap((page) => LANGS.map((lang) => `${page}:${lang}`)).filter((key) => key !== 'home:en');
        for (const name of ['preview_description', 'preview_image']) {
            expect(Object.keys(map(name)).sort()).toEqual(['default', ...pages].sort());
        }
        for (const image of Object.values(map('preview_image'))) {
            expect(existsSync(new URL(`../../static/${image}`, import.meta.url)), image).toBe(true);
        }
    });

    it('keeps the language of the link up to the app shell', () => {
        expect(conf).toContain('try_files $uri $uri/ /index.html$is_args$args;');
    });

    it('keeps what app.html says as the default', () => {
        for (const name of ['preview_title', 'preview_alt', 'preview_description']) {
            expect(html).toContain(`content="${map(name).default}"`);
        }
    });
});

describe('manifests', () => {
    const manifest = (lang: string) => JSON.parse(read(`static/manifest${lang === 'en' ? '' : `.${lang}`}.json`));

    it.each(LANGS)('is the same app in %s, but for its texts', (lang) => {
        const { lang: said, description, shortcuts, ...rest } = manifest(lang);
        const { lang: _lang, description: _description, shortcuts: reference, ...expected } = manifest('en');
        expect(said).toBe(lang);
        expect(description).toBeTruthy();
        expect(rest).toEqual(expected);
        expect(shortcuts.map((s: { url: string }) => s.url)).toEqual(reference.map((s: { url: string }) => s.url));
    });

    it('is not held in portrait', () => {
        expect(manifest('en').id).toBe('/');
        expect(manifest('en').orientation).toBeUndefined();
    });
});

describe('pageTitle', () => {
    const inFrench = (key: TranslationKey) => fr[key];

    it('names the screen and the group', () => {
        expect(pageTitle(inFrench, { route: '/k/[id]/balance', group: 'Week-end à Lisbonne' })).toBe('Équilibre · Week-end à Lisbonne - Kimpay');
        expect(pageTitle(inFrench, { route: '/k/[id]' })).toBe('Dépenses - Kimpay');
        expect(pageTitle(inFrench, { route: '/' })).toBe('Mes Kimpays - Kimpay');
    });

    it('says when there is no such page, and leaves the read-only link its own', () => {
        expect(pageTitle((key) => en[key], { route: null, status: 404 })).toBe('Page not found - Kimpay');
        expect(pageTitle((key) => en[key], { route: '/r/[token]' })).toBeNull();
        expect(pageTitle((key) => en[key], { route: '/shortcut/[action]' })).toBe('Kimpay');
    });
});
