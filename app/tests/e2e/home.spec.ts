import { test, expect } from '@playwright/test';
import { addsMember, createKimpay, dismissInstallPrompt } from './test-utils';

test.describe('Home and new group', () => {
    test('a new group asks who is in, then offers the link', async ({ page }) => {
        await createKimpay(page, 'Setup Test', 'Alice');
        await dismissInstallPrompt(page);

        const card = page.getByRole('region', { name: 'Getting started' });
        await expect(card).toBeVisible();
        await card.getByRole('textbox', { name: 'Add a name' }).fill('Bob');
        await addsMember(page, card.getByRole('button', { name: 'Add', exact: true }));
        await expect(card.getByText('Bob')).toBeVisible();

        await card.getByRole('button', { name: 'Invite', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Invite to the Kimpay' })).toBeVisible();
    });

    test('joining is a link under the main action', async ({ page }) => {
        await createKimpay(page, 'Join Test', 'Alice');
        await page.goto('/');
        await expect(page.getByRole('button', { name: 'Create a Kimpay' })).toBeVisible();
        await page.getByRole('button', { name: 'I have a link or a QR code' }).click();
        await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
    });

    test('the form opened is ready to type in', async ({ page }) => {
        await createKimpay(page, 'Focus Test', 'Alice');
        await page.goto('/');
        await page.getByRole('button', { name: 'Create a Kimpay' }).click();
        await expect(page.getByLabel('Kimpay name', { exact: true })).toBeFocused();
        await expect(page.getByLabel('Kimpay name', { exact: true })).toBeInViewport();
    });

    test("a member's own link, pasted, asks if it is them", async ({ page, browser }) => {
        await createKimpay(page, 'Paste Test', 'Alice');
        await dismissInstallPrompt(page);
        const card = page.getByRole('region', { name: 'Getting started' });
        await card.getByRole('textbox', { name: 'Add a name' }).fill('Bob');
        await addsMember(page, card.getByRole('button', { name: 'Add', exact: true }));
        await expect(card.getByText('Bob')).toBeVisible();
        await page.getByRole('navigation').getByRole('link', { name: 'Members' }).click();
        await page.getByRole('button', { name: /Bob/ }).filter({ hasText: 'Their link' }).click();
        const link = (await page.getByRole('dialog', { name: 'Invite Bob' }).locator('.font-mono').textContent())!;

        const other = await (await browser.newContext()).newPage();
        await other.goto('/');
        await other.getByRole('button', { name: 'I have a link or a QR code' }).click();
        const field = other.getByLabel('Invite link');
        await field.fill('not a link');
        await field.press('Enter');
        await expect(field).toHaveAccessibleDescription('Kimpay not found');

        await field.fill(`Join us! ${link} `);
        await field.press('Enter');
        const identity = other.getByRole('dialog');
        await expect(identity.getByText('Are you Bob?')).toBeVisible();

        // Not them: the free name comes first, the one in use is said to be.
        await identity.getByRole('button', { name: "No, I'm someone else" }).click();
        const names = identity.getByRole('button', { name: /^(BO|AL)?\s*(Bob|Alice)/ });
        await expect(names.first()).toContainText('Bob');
        await expect(names.nth(1)).toContainText('Already in the group');

        // A wrong link is not a dead end.
        await identity.getByRole('link', { name: 'My Kimpays' }).click();
        await expect(other).toHaveURL(/\/$/);
        await expect(identity).toBeHidden();
        await other.context().close();
    });

    test('losing the connection keeps what was typed, and a group can still be created', async ({ page }) => {
        // The server does not answer: offline mode, whatever the browser says.
        await page.goto('/');
        await page.getByLabel('Kimpay name', { exact: true }).fill('Metro Trip');
        await page.getByLabel('Your first name').fill('Alice');
        await page.getByLabel('Get the link by email').fill('alice@kimpay.test');
        await page.evaluate(() => window.dispatchEvent(new Event('offline')));
        await page.route('**/api/**', (route) => route.abort());

        await expect(page.getByText("Kimpay isn't responding right now").first()).toBeVisible();
        await expect(page.getByLabel('Kimpay name', { exact: true })).toHaveValue('Metro Trip');
        await expect(page.getByText("Created on this device, shared once you're back online.")).toBeVisible();
        await page.getByRole('button', { name: 'Create the Kimpay' }).click();
        await expect(page).toHaveURL(/\/k\//);
        await expect(page.getByText('Metro Trip').first()).toBeVisible();
        await expect(page.getByText("You're offline: the email was not sent")).toBeVisible();
    });

    test('archives a group and restores it', async ({ page, isMobile }) => {
        // Pointer devices: a button on hover; phones swipe the line.
        test.skip(isMobile, 'Swipe gesture');
        await createKimpay(page, 'Trip A', 'Alice');
        await page.goto('/');
        await page.getByRole('button', { name: 'Create a Kimpay' }).click();
        await page.getByLabel('Kimpay name', { exact: true }).fill('Trip B');
        await page.getByLabel('Your first name').fill('Alice');
        await page.getByRole('button', { name: 'Create the Kimpay' }).click();
        await expect(page).toHaveURL(/\/k\//);
        await page.goto('/');

        const tripA = page.getByRole('link', { name: /Trip A/ });
        await tripA.hover();
        await page.locator('.group', { has: tripA }).getByRole('button', { name: 'Archive' }).click();
        await expect(page.getByText('Trip A archived')).toBeVisible();
        await expect(tripA).toBeHidden();

        // By mistake: "Undo" puts it back. Then archived for good.
        await page.getByRole('button', { name: 'Undo' }).click();
        await expect(tripA).toBeVisible();
        await tripA.hover();
        await page.locator('.group', { has: tripA }).getByRole('button', { name: 'Archive: Trip A' }).click();
        await expect(tripA).toBeHidden();

        await page.getByRole('button', { name: 'Archived (1)' }).click();
        await expect(tripA).toBeVisible();
        await tripA.hover();
        await page.locator('.group', { has: tripA }).getByRole('button', { name: 'Restore' }).click();
        await expect(page.getByRole('button', { name: /Archived/ })).toBeHidden();
        await expect(tripA).toBeVisible();
    });

    test('the switcher folds the archived groups', async ({ page }) => {
        await createKimpay(page, 'Trip A', 'Alice');
        await dismissInstallPrompt(page);
        await page.goto('/');
        await page.getByRole('button', { name: 'Create a Kimpay' }).click();
        await page.getByLabel('Kimpay name', { exact: true }).fill('Trip B');
        await page.getByLabel('Your first name').fill('Alice');
        await page.getByRole('button', { name: 'Create the Kimpay' }).click();
        await expect(page).toHaveURL(/\/k\//);
        await page.goto('/');
        const tripA = page.getByRole('link', { name: /Trip A/ });
        await tripA.click();
        await page.getByRole('navigation').getByRole('link', { name: 'Settings', exact: true }).click();
        await page.getByRole('button', { name: /^archive kimpay/i }).click();
        await expect(page).toHaveURL(/\/$/);

        await page.getByRole('link', { name: /Trip B/ }).click();
        await page.getByRole('button', { name: /Trip B/ }).click();
        await expect(page.getByRole('link', { name: /Trip B/ })).toBeVisible();
        await expect(tripA).toBeHidden();
        await page.getByRole('button', { name: 'Archived (1)' }).click();
        await expect(tripA).toBeVisible();
    });
});
