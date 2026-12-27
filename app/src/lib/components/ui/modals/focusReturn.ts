/**
 * Where the focus goes back when a sheet, a panel or a dialog closes. The
 * browser would only do it on `dialog.close()`, never called: a dialog leaves
 * the page with its closing animation.
 */

/** The focusable element of an open modal (see Modal's `data-modal-panel`) → where its own focus goes back. */
const paths = new WeakMap<Element, HTMLElement[]>();

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]';

// Safari does not focus a button clicked or tapped: the last one is kept, to
// go back to it all the same.
let clicked: { element: HTMLElement; at: number } | null = null;

if (typeof document !== 'undefined') {
    document.addEventListener(
        'click',
        (e) => {
            const element = e.target instanceof Element ? e.target.closest<HTMLElement>(FOCUSABLE) : null;
            clicked = element && { element, at: e.timeStamp };
        },
        true,
    );
}

function isNowhere(element: Element | null): boolean {
    return !element || element === document.body;
}

/**
 * To call right before a modal opens (once open, a field in it may have taken
 * the focus). The places to go back to, the best first: what opened it, else
 * the modal it was opened from (its button may be gone), else what opened
 * that one, and so on.
 */
export function focusPath(): HTMLElement[] {
    const active = document.activeElement;
    let opener: HTMLElement | null = null;
    if (!isNowhere(active)) opener = active as HTMLElement;
    else if (clicked && performance.now() - clicked.at < 1000) opener = clicked.element;

    const host = opener
        ? opener.closest<HTMLElement>('[data-modal-panel]')
        : [...document.querySelectorAll<HTMLElement>('dialog:modal [data-modal-panel]')].at(-1);
    const path = opener ? [opener] : [];
    if (host) {
        if (host !== opener) path.push(host);
        path.push(...(paths.get(host) ?? []));
    }
    return path;
}

/** The modal is open: what is opened from it can go back further than it. */
export function rememberPath(panel: Element, path: HTMLElement[]) {
    paths.set(panel, path);
}

/** The modal (`node`) is gone. Leaves the focus alone when it is already somewhere else. */
export function returnFocus(node: Element, path: HTMLElement[]) {
    const active = document.activeElement;
    if (!isNowhere(active) && !node.contains(active)) return;
    for (const element of path) {
        if (!element.isConnected || node.contains(element)) continue;
        // Refused by what is disabled, or inert under another dialog.
        element.focus({ preventScroll: true });
        if (document.activeElement === element) return;
    }
}
