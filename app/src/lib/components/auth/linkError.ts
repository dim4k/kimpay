import type { TranslationKey } from '#lib/locales/en.js';
import { isNetworkError } from '#lib/utils/errors.js';

/** Why a login link could not be asked for (login and sign up). */
export function linkErrorKey(e: unknown): TranslationKey {
    if ((e as { status?: number } | null)?.status === 429) return 'home.recover.too_many';
    return isNetworkError(e) ? 'error.network' : 'home.recover.error';
}
