import { derived, get, writable } from "svelte/store";
import { en, type TranslationKey } from "./locales/en";
import { STORAGE_KEYS } from "./constants";
import { prefs } from "./utils/prefs";

export type { TranslationKey };

type Texts = Record<TranslationKey, string>;

// English comes with the app (types, and texts shown when all else fails), the
// others only when used. The service worker keeps them all: switching
// language works offline too.
const LOADERS: Record<string, () => Promise<Texts>> = {
    en: () => Promise.resolve(en),
    fr: () => import("./locales/fr").then((m) => m.fr),
    de: () => import("./locales/de").then((m) => m.de),
    es: () => import("./locales/es").then((m) => m.es),
    pt: () => import("./locales/pt").then((m) => m.pt),
};

/** Each language in its own language, for the language switcher */
export const LOCALE_NAMES: Record<string, string> = {
    en: "English",
    fr: "Français",
    de: "Deutsch",
    es: "Español",
    pt: "Português",
};

// The languages loaded so far.
const loaded = writable<Record<string, Texts>>({ en });

/** Loads the texts of a language, once. Fails without network, before the service worker kept them. */
export async function loadLocale(lang: string): Promise<Texts> {
    const known = get(loaded)[lang];
    if (known) return known;
    const texts = await (LOADERS[lang] ?? LOADERS.en!)();
    loaded.update((all) => ({ ...all, [lang]: texts }));
    return texts;
}

function getInitialLocale(): string {
    const saved = prefs.get(STORAGE_KEYS.LOCALE);
    if (saved && saved in LOADERS) return saved;
    if (typeof navigator !== "undefined") {
        const lang = navigator.language?.split("-")[0];
        return lang && lang in LOADERS ? lang : "en";
    }
    return "en";
}

const current = writable(getInitialLocale());
let wanted = get(current);

/**
 * The current language. Set, it changes at once when its texts are there, else
 * as soon as they are (the last one asked for wins).
 */
export const locale = {
    subscribe: current.subscribe,
    async set(lang: string): Promise<void> {
        wanted = lang;
        if (lang in get(loaded)) return current.set(lang);
        try {
            await loadLocale(lang);
        } catch (e) {
            // Nothing changes on screen rather than English in its place.
            console.error("Language not loaded", lang, e);
            if (wanted === lang) wanted = get(current);
            return;
        }
        if (wanted === lang) current.set(lang);
    },
};

/** The texts of the first screen, asked for at once: awaited before it renders (routes/+layout.ts). */
export const localeReady: Promise<void> = loadLocale(wanted).then(
    () => {},
    // In English until the next start, the choice is kept.
    (e) => console.error("Language not loaded", wanted, e),
);

// Remembered on this device
current.subscribe((value) => prefs.set(STORAGE_KEYS.LOCALE, value));

const pluralRules = new Map<string, Intl.PluralRules>();

/**
 * The key to read for `count`: "key_one" when the language says "1 expense"
 * (and "0 dépense" in French), "key" otherwise.
 */
function pluralKey(key: TranslationKey, lang: string, count: string): TranslationKey {
    if (!pluralRules.has(lang)) pluralRules.set(lang, new Intl.PluralRules(lang));
    const one = `${key}_one`;
    return pluralRules.get(lang)!.select(Number(count)) === "one" && one in en ? (one as TranslationKey) : key;
}

/**
 * Derived translation function store.
 * Usage: $t('key') or $t('key', { var: 'value' }); with a `count` variable,
 * the singular form ("key_one") when there is one.
 */
export const t = derived(
    [current, loaded],
    ([$locale, $loaded]) =>
        (key: TranslationKey, vars: Record<string, string> = {}): string => {
            if (vars.count !== undefined) key = pluralKey(key, $locale, vars.count);
            let text = $loaded[$locale]?.[key] || en[key] || key;

            // Variable replacement with {var} syntax
            Object.keys(vars).forEach((k) => {
                text = text.replaceAll(`{${k}}`, vars[k] || "");
            });

            return text;
        }
);
