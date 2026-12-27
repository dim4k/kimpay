import { writable } from 'svelte/store';
import { browser } from '$app/env';
import { STORAGE_KEYS } from '#lib/constants.js';
import { prefs } from '#lib/utils/prefs.js';

type Theme = 'light' | 'dark';

/** The header's background (--card) in each theme. app.html applies the same before the first paint. */
const THEME_COLORS: Record<Theme, string> = { light: '#ffffff', dark: '#0f172a' };

/** What the user picked: a theme, or follow the system ("Auto"). */
export type ThemeChoice = Theme | 'system';

function createThemeStore() {
    // The theme in use (what `$theme` reads).
    const { subscribe, set } = writable<Theme>('light');
    const choice = writable<ThemeChoice>('system');
    let current: ThemeChoice = 'system';
    let media: MediaQueryList | null = null;
    // On paper: light, the browser leaves the dark backgrounds out.
    let printing = false;

    function apply() {
        const chosen: Theme = current === 'system' ? (media?.matches ? 'dark' : 'light') : current;
        const resolved: Theme = printing ? 'light' : chosen;
        set(resolved);
        document.documentElement.classList.toggle('dark', resolved === 'dark');
        // The browser's bar takes the header's color (--card of each theme).
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[resolved]);
    }

    return {
        subscribe,
        /** The user's choice, including "system" */
        choice: { subscribe: choice.subscribe },
        init: () => {
            if (!browser) return;
            media = window.matchMedia('(prefers-color-scheme: dark)');
            const stored = prefs.get(STORAGE_KEYS.THEME);
            current = stored === 'light' || stored === 'dark' ? stored : 'system';
            choice.set(current);
            apply();
            // Follows the system while no theme is picked.
            media.addEventListener('change', () => {
                if (current === 'system') apply();
            });
            const print = (on: boolean) => () => {
                printing = on;
                apply();
            };
            window.addEventListener('beforeprint', print(true));
            window.addEventListener('afterprint', print(false));
        },
        choose: (next: ThemeChoice) => {
            if (!browser) return;
            current = next;
            choice.set(next);
            prefs.set(STORAGE_KEYS.THEME, next === 'system' ? null : next);
            apply();
        },
    };
}

export const theme = createThemeStore();
