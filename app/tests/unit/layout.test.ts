import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

describe('the computer layout', () => {
    it('is the same condition in the code (layout.wide) and in the markup (wide:)', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
        vi.stubGlobal('window', globalThis);
        const { WIDE } = await import('../../src/lib/stores/layout.svelte');
        const css = readFileSync(new URL('../../src/app.css', import.meta.url), 'utf8');
        expect(css).toContain(`@custom-variant wide (@media ${WIDE});`);
        vi.unstubAllGlobals();
    });
});
