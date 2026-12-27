import { untrack } from 'svelte';
import { MediaQuery } from 'svelte/reactivity';

/**
 * The computer layout, for the code: the SAME condition as the `wide:` variant
 * of app.css (what it excludes, and why, is told there).
 */
export const WIDE =
    '(min-width: 64rem) or ((min-width: 48rem) and ((min-height: 30rem) or ((pointer: coarse) and (min-device-width: 600px) and (min-device-height: 600px))))';

const wide = new MediaQuery(WIDE);
// Tailwind's `lg`, always wide too.
const lg = new MediaQuery('min-width: 64rem');

/**
 * The computer layout: when `wide`, a rail of tabs on the left and sheets
 * opened as a panel on the right (over the page); from `lg`, the page makes
 * room for the panel instead. Phones, also lying down, keep the tab bar and
 * the sheets.
 */
class Layout {
    /** Panels open (see Modal's `panel`): the page leaves them their width. */
    panels = $state(0);

    /** Modal dialogs open, the one on top last (see Modal). */
    private dialogs = $state.raw<HTMLDialogElement[]>([]);

    get wide(): boolean {
        return wide.current;
    }

    get large(): boolean {
        return lg.current;
    }

    /**
     * The dialog on top: the rest of the page is inert under it, so what must
     * be seen and heard meanwhile (toasts) goes in it.
     */
    get topDialog(): HTMLDialogElement | undefined {
        return this.dialogs.at(-1);
    }

    /** For an effect: the dialog is on top until the function returned is called. */
    dialogOpened(dialog: HTMLDialogElement): () => void {
        // Read and written from effects, which must not depend on it.
        untrack(() => (this.dialogs = [...this.dialogs, dialog]));
        return () => untrack(() => (this.dialogs = this.dialogs.filter((d) => d !== dialog)));
    }
}

export const layout = new Layout();
