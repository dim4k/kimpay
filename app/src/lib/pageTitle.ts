import type { TranslationKey } from '#lib/i18n.js';

type Translate = (key: TranslationKey) => string;

/** The screen of each route inside a group, named as its tab. */
const GROUP_SCREENS: Record<string, TranslationKey> = {
    '/k/[id]': 'nav.expenses',
    '/k/[id]/balance': 'nav.balance',
    '/k/[id]/members': 'nav.members',
    '/k/[id]/settings': 'nav.settings',
    '/k/[id]/settings/activity': 'activity.title',
    '/k/[id]/add': 'expense.add.title',
    '/k/[id]/edit/[expenseId]': 'expense.edit.title',
};

/**
 * The title of the browser tab, also read out by screen readers at each
 * change of page: "Balance · Weekend in Lisbon - Kimpay". Null when the page
 * sets its own (the read-only link).
 */
export function pageTitle(
    t: Translate,
    { route, group, status }: { route: string | null; group?: string | undefined; status?: number | undefined },
): string | null {
    if (status) return `${t(status === 404 ? 'error.404.tab' : 'error.page.title')} - Kimpay`;
    if (route === '/r/[token]') return null;
    if (route === '/') return `${t('my_kimpays.title')} - Kimpay`;
    const screen = route ? GROUP_SCREENS[route] : undefined;
    if (!screen) return 'Kimpay';
    return `${[t(screen), group].filter(Boolean).join(' · ')} - Kimpay`;
}
