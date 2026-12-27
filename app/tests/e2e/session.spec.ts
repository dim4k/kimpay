import { test, expect, type APIRequestContext, type Browser } from '@playwright/test';
import { createKimpay, dismissInstallPrompt, expireSession, loginWithNewAccount, openMagicLink } from './test-utils';

const PB_URL = process.env.PUBLIC_POCKETBASE_URL || 'http://localhost:8090';

/** Another device where the account is logged in, on the home page. */
async function otherDevice(browser: Browser, request: APIRequestContext, userId: string) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await openMagicLink(page, request, userId);
    return page;
}

test.describe('Session and account on several devices', { tag: '@chromium-only' }, () => {
    test.beforeEach(async ({ page }) => {
        await createKimpay(page, 'First Trip', 'Alice');
        await dismissInstallPrompt(page);
    });

    test('An expired session is said, keeps the groups, and never creates a lost group', async ({ page, browser, request }) => {
        const userId = await loginWithNewAccount(page, request, 'Alice');
        await expireSession(page, request, userId);
        await page.goto('/');

        const notice = page.getByTestId('session-expired');
        await expect(notice).toBeVisible();
        await expect(page.getByRole('link', { name: /First Trip/ })).toBeVisible();

        // Not created until the choice is made.
        await page.getByRole('button', { name: 'Create a Kimpay' }).first().click();
        await page.getByLabel('Kimpay name', { exact: true }).fill('Second Trip');
        await page.getByLabel('Your first name').fill('Alice');
        const create = page.getByRole('button', { name: /^create the kimpay$/i });
        await create.click();
        await expect(page.getByText('Log in again first, or continue without an account.')).toBeVisible();
        await expect(page).toHaveURL(/\/$/);

        // An account stays optional...
        await notice.getByRole('button', { name: 'Continue without an account' }).click();
        await expect(notice).toBeHidden();
        await create.click();
        await expect(page).toHaveURL(/\/k\//);

        // ... and the group joins it on the next login, for every device.
        await expect(page.getByText('Second Trip').first()).toBeVisible();
        const owned = page.waitForResponse((r) => r.url().includes('/own') && r.ok());
        await openMagicLink(page, request, userId);
        await owned;
        const other = await otherDevice(browser, request, userId);
        await expect(other.getByRole('link', { name: /Second Trip/ })).toBeVisible();
        await expect(other.getByRole('link', { name: /First Trip/ })).toBeVisible();
        await other.context().close();
    });

    test('A session ending while the app is open stops the creation', async ({ page, request }) => {
        await loginWithNewAccount(page, request, 'Alice');
        await page.goto('/');
        await page.getByRole('button', { name: 'Create a Kimpay' }).first().click();
        await page.getByLabel('Kimpay name', { exact: true }).fill('Second Trip');
        await page.route('**/api/kimpay/create', (route) => route.fulfill({ status: 401, json: { message: 'Session expired' } }));
        await page.getByRole('button', { name: /^create the kimpay$/i }).click();
        await expect(page.getByTestId('session-expired')).toBeVisible();
        await expect(page).toHaveURL(/\/$/);
    });

    test('A server error does not log out', async ({ page, request }) => {
        await loginWithNewAccount(page, request, 'Alice');
        await page.route('**/auth-refresh*', (route) => route.fulfill({ status: 502, body: 'Bad gateway' }));
        const refreshed = page.waitForResponse('**/auth-refresh*');
        await page.goto('/');
        await refreshed;
        await expect(page.getByRole('link', { name: /First Trip/ })).toBeVisible();
        await expect(page.getByTestId('session-expired')).toBeHidden();
        expect(await page.evaluate(() => !!JSON.parse(localStorage.getItem('pocketbase_auth') ?? '{}').token)).toBe(true);
    });

    test('A group created on one device shows up on the other, back on its tab', async ({ page, browser, request }) => {
        const userId = await loginWithNewAccount(page, request, 'Alice');
        const other = await otherDevice(browser, request, userId);
        await expect(other.getByRole('link', { name: /First Trip/ })).toBeVisible();

        await page.goto('/');
        await page.getByRole('button', { name: 'Create a Kimpay' }).first().click();
        await page.getByLabel('Kimpay name', { exact: true }).fill('Second Trip');
        await page.getByRole('button', { name: /^create the kimpay$/i }).click();
        await expect(page).toHaveURL(/\/k\//);

        await expect(async () => {
            await other.evaluate(() => window.dispatchEvent(new Event('focus')));
            await expect(other.getByRole('link', { name: /Second Trip/ })).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 20_000 });
        // The latest changed first, with its size though never opened there.
        await expect(other.locator('main a[href^="/k/"]').first()).toContainText('Second Trip');
        await expect(other.locator('main a[href^="/k/"]').first()).toContainText('1 person');
        await other.context().close();
    });

    test('The owner can still delete a group after leaving it', async ({ page, request }) => {
        const url = page.url();
        const id = new URL(url).pathname.split('/')[2];
        await loginWithNewAccount(page, request, 'Alice');
        const token = await page.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')!).token);
        await expect(async () => {
            const { owner } = await (await request.get(`${PB_URL}/api/collections/kimpays/records/${id}`)).json();
            expect(owner).not.toBe('');
        }).toPass();
        const { created_by } = await (await request.get(`${PB_URL}/api/collections/kimpays/records/${id}`)).json();
        const headers = { Authorization: token };
        expect((await request.patch(`${PB_URL}/api/collections/participants/records/${created_by}`, { headers, data: { user: '' } })).ok()).toBe(true);
        // Nobody else can.
        expect((await request.delete(`${PB_URL}/api/collections/kimpays/records/${id}`)).ok()).toBe(false);
        expect((await request.delete(`${PB_URL}/api/collections/kimpays/records/${id}`, { headers })).status()).toBe(204);
    });

    test('Without an account: no listing of the members, but joining and adding expenses work', async ({ page, browser, request }) => {
        const listed = await request.get(`${PB_URL}/api/collections/participants/records`);
        expect((await listed.json()).items ?? []).toEqual([]);

        const guest = await (await browser.newContext()).newPage();
        await guest.goto(page.url());
        const identity = guest.getByRole('dialog');
        await expect(identity.getByText('Alice')).toBeVisible();
        await identity.getByPlaceholder('Your name').fill('Bob');
        await identity.getByRole('button', { name: 'Join' }).click();
        await expect(identity).toBeHidden();

        const id = new URL(page.url()).pathname.split('/')[2];
        const group = await (await request.get(`${PB_URL}/api/kimpay/${id}/data`)).json();
        const bob = group.expand.participants_via_kimpay.find((p: { name: string }) => p.name === 'Bob');
        expect(bob).toBeTruthy();
        const expense = await request.post(`${PB_URL}/api/collections/expenses/records`, {
            data: { kimpay: id, description: 'Pizza', amount: 20, currency: 'EUR', date: new Date().toISOString(), payer: bob.id, created_by: bob.id, involved: [bob.id] },
        });
        expect(expense.ok(), await expense.text()).toBe(true);
        await expect(guest.getByText('Pizza')).toBeVisible();
        // Still there after coming back, still without an account.
        await guest.goto('/');
        await expect(guest.getByRole('link', { name: /First Trip/ })).toBeVisible();
        await guest.context().close();
    });
});
