import { test, expect } from '@playwright/test';
import { createKimpay, dismissInstallPrompt, expenseSheet, waitForServiceWorker } from './test-utils';

const PB_URL = process.env.PUBLIC_POCKETBASE_URL || 'http://localhost:8090';

test.describe('App shell', () => {
    test('The tab says the screen and the group, and groups stay out of search engines', async ({ page }) => {
        await page.goto('/');
        await expect(page).toHaveTitle('My Kimpays - Kimpay');
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');

        await createKimpay(page, 'Title Test', 'Alice');
        await dismissInstallPrompt(page);
        await expect(page).toHaveTitle('Expenses · Title Test - Kimpay');
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
        await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);

        await page.goto(`${new URL(page.url()).pathname}/balance`);
        await expect(page).toHaveTitle('Balance · Title Test - Kimpay');
    });

    test.describe('in German, in the dark', () => {
        test.use({ locale: 'de-DE', colorScheme: 'dark' });

        test('The language and the theme are there from the first content', async ({ page }) => {
            // What each change of the page looked like
            await page.addInitScript(() => {
                const seen: string[] = [];
                (window as unknown as { seen: string[] }).seen = seen;
                new MutationObserver(() => {
                    if (document.body) seen.push(`${document.documentElement.className} ${document.title}`);
                }).observe(document, { subtree: true, childList: true });
            });
            await page.goto('/');
            await expect(page).toHaveTitle('Meine Kimpays - Kimpay');
            const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
            expect(seen.filter((s) => !s.includes('dark') || s.includes('My Kimpays'))).toEqual([]);
            await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.de.json');
            await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0f172a');
        });
    });

    test.describe('with the service worker', () => {
        test.use({ serviceWorkers: 'allow' });

        test('A photo shared to the installed app opens a new expense, offline too', { tag: '@chromium-only' }, async ({ page, context }) => {
            await createKimpay(page, 'Share Test', 'Alice');
            await dismissInstallPrompt(page);
            await waitForServiceWorker(page);
            await page.reload();
            await expect(page.getByText('Share Test')).toBeVisible();
            await context.setOffline(true);

            // What the phone's Share menu sends (share_target of the manifest)
            await page.evaluate(() => {
                const form = document.createElement('form');
                Object.assign(form, { method: 'POST', action: '/shortcut/scan', enctype: 'multipart/form-data' });
                form.innerHTML = '<input type="file" name="receipt" data-testid="shared">';
                document.body.append(form);
            });
            await page.getByTestId('shared').setInputFiles({
                name: 'receipt.png',
                mimeType: 'image/png',
                buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
            });
            await page.evaluate(() => document.querySelector<HTMLFormElement>('form[action="/shortcut/scan"]')!.submit());

            await expect(page).toHaveURL(/\/k\/[a-z0-9]+\/add$/);
            await expect(expenseSheet(page)).toBeVisible();
            // Taken by the form, not left for the next one
            expect(await page.evaluate(async () => (await (await caches.open('shared-receipt')).keys()).length)).toBe(0);
        });
    });
});

test.describe('Restoring a deleted expense, on the server', { tag: '@chromium-only' }, () => {
    const newId = () => Array.from({ length: 15 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

    test('Once, as it was, unless someone in it is gone', async ({ request }) => {
        const [group, alice, bob] = [newId(), newId(), newId()];
        const api = `${PB_URL}/api`;
        const created = await request.post(`${api}/kimpay/create`, {
            data: { id: group, name: 'Restore', currency: 'EUR', invite_token: newId() + newId(), creator: { id: alice, name: 'Alice' }, participants: [{ id: bob, name: 'Bob' }] },
        });
        expect(created.ok()).toBe(true);
        const expense = {
            id: newId(), kimpay: group, description: 'Hotel', amount: 90, currency: 'USD', exchange_rate: 0.9, date: '2026-10-01 00:00:00.000Z',
            payer: alice, involved: [alice, bob], split: { mode: 'shares', values: { [alice]: 2, [bob]: 1 } }, created_by: alice, notes: 'Deposit',
        };
        expect((await request.post(`${api}/collections/expenses/records`, { data: expense })).ok()).toBe(true);

        const deleteIt = async () => {
            expect((await request.delete(`${api}/collections/expenses/records/${expense.id}`)).ok()).toBe(true);
            const [line] = await (await request.get(`${api}/kimpay/${group}/activity`)).json();
            expect(line).toMatchObject({ action: 'expense_deleted', restorable: true });
            // The full copy stays on the server.
            expect(line).not.toHaveProperty('copy');
            return `${api}/kimpay/${group}/activity/${line.id}/restore`;
        };

        const url = await deleteIt();
        const answers = await Promise.all([request.post(url), request.post(url)]);
        expect(answers.map((r) => r.status()).sort()).toEqual([200, 409]);
        expect(await (await request.get(`${api}/collections/expenses/records/${expense.id}`)).json()).toMatchObject(expense);
        const [line] = await (await request.get(`${api}/kimpay/${group}/activity`)).json();
        expect(line).toMatchObject({ action: 'expense_restored', target: expense.id });

        const again = await deleteIt();
        expect((await request.delete(`${api}/collections/participants/records/${bob}`)).ok()).toBe(true);
        const refused = await request.post(again);
        expect(refused.status()).toBe(409);
        expect(await refused.json()).toMatchObject({ reason: 'member_missing', names: ['Bob'] });
    });
});
