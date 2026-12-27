import { localeReady } from '#lib/i18n.js';

export const ssr = false;
export const prerender = false;

// The first screen waits for its texts (only English comes with the app).
export const load = async () => {
    await localeReady;
};
