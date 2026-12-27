import { describe, it, expect, beforeAll } from 'vitest';
import { get } from 'svelte/store';
import { loadLocale, locale, LOCALE_NAMES, t, type TranslationKey } from '../../src/lib/i18n';

function translate(lang: string, key: TranslationKey, vars: Record<string, string> = {}): string {
    locale.set(lang);
    return get(t)(key, vars);
}

const LANGS = Object.keys(LOCALE_NAMES);
const locales: Record<string, Record<TranslationKey, string>> = {};

describe('i18n, a language not loaded yet', () => {
    it('changes once its texts are there, never through English', async () => {
        await locale.set('en');
        const seen: string[] = [];
        const stop = t.subscribe((translate) => seen.push(translate('nav.expenses')));
        const change = locale.set('pt');
        expect(get(locale)).toBe('en');
        await change;
        stop();
        expect(get(locale)).toBe('pt');
        expect([...new Set(seen)]).toEqual(['Expenses', 'Despesas']);
    });

    it('keeps the last language asked for', async () => {
        await Promise.all([locale.set('es'), locale.set('en')]);
        expect(get(locale)).toBe('en');
    });

    it('stays in English for an unknown one', async () => {
        expect(await loadLocale('xx')).toBe(await loadLocale('en'));
    });
});

describe('i18n', () => {
    beforeAll(async () => {
        for (const lang of LANGS) locales[lang] = await loadLocale(lang);
    });

    it('picks the singular form for one', () => {
        expect(translate('en', 'expense.list.count', { count: '1' })).toBe('1 expense');
        expect(translate('en', 'expense.list.count', { count: '3' })).toBe('3 expenses');
        expect(translate('en', 'expense.list.count', { count: '0' })).toBe('0 expenses');
    });

    it('says "0 dépense" in French', () => {
        expect(translate('fr', 'expense.list.count', { count: '0' })).toBe('0 dépense');
        expect(translate('fr', 'filter.results', { count: '2' })).toBe('2 résultats');
    });

    it('keeps the base key when there is no singular form', () => {
        expect(translate('en', 'home.archive.title', { count: '1' })).toBe('Archived (1)');
    });

    it('replaces a variable used twice', () => {
        expect(translate('en', 'members.merge.desc', { name: 'Léa' }).match(/Léa/g)).toHaveLength(2);
    });

    it.each(LANGS)('writes no "(s)" plurals in %s', (lang) => {
        const pseudo = Object.entries(locales[lang]!).filter(([, text]) => /\w\((s|e|n|en|es|er|a|se)\)/.test(text));
        expect(pseudo).toEqual([]);
    });

    it('writes English in sentence case', () => {
        // "Sign Up", "Confirm Payment": a capital after the first word (names and acronyms aside).
        const allowed = /\b(Kimpay|Kimpays|PayPal|Revolut|CSV|Markdown|QR|HTTPS|Safari|iPhone|Home|Screen|I|Earth|Lisbon|Leah|Tom)\b/g;
        const titled = Object.entries(locales.en!).filter(([, text]) =>
            text.replace(allowed, '').split(/[.!?:]\s+/).some((sentence) => /^\S+.*\s[A-Z][a-z]/.test(sentence)),
        );
        expect(titled).toEqual([]);
    });
});
