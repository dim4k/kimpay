import { test, expect } from '@playwright/test';
import { addsMember, closeExpenseSheet, createKimpay, dismissInstallPrompt, expenseSheet } from './test-utils';

test('opened before the group is loaded, a new expense is for everyone once it is', async ({ page }) => {
    await createKimpay(page, 'Slow Test', 'Alice');
    await dismissInstallPrompt(page);
    await page.getByRole('textbox', { name: 'Add a name' }).fill('Bob');
    await addsMember(page, page.getByRole('button', { name: 'Add', exact: true }));
    await expect(page.getByText('Bob').first()).toBeVisible();
    const group = new URL(page.url()).pathname;

    // Nothing kept on this device but who I am, and a server slow to answer
    await page.evaluate(async () => {
        for (const { name } of await indexedDB.databases()) {
            const db = await new Promise<IDBDatabase>((done) => {
                const open = indexedDB.open(name!);
                open.onsuccess = () => done(open.result);
            });
            for (const store of db.objectStoreNames) {
                const tx = db.transaction(store, 'readwrite');
                const cursor = tx.objectStore(store).openCursor();
                cursor.onsuccess = () => {
                    const at = cursor.result;
                    if (!at) return;
                    if (at.value?.expand) {
                        const { expand: _, ...rest } = at.value;
                        at.update(rest);
                    }
                    at.continue();
                };
                await new Promise((done) => (tx.oncomplete = done));
            }
            db.close();
        }
    });
    await page.route(/\/api\/collections\/kimpays\/records\//, async (route) => {
        await new Promise((done) => setTimeout(done, 1500));
        await route.continue();
    });

    await page.goto(`${group}/add`);
    await page.getByPlaceholder('What was it for?').fill('Dinner');
    await page.getByPlaceholder('0.00').fill('30');
    await expect(expenseSheet(page).getByRole('button', { name: /For whom/ })).toContainText('Everyone');
    await expenseSheet(page).getByRole('button', { name: /save expense/i }).click();
    await expect(page.getByRole('button', { name: /^Dinner/ })).toBeVisible();
});

test.describe('Expense form', () => {
    test.beforeEach(async ({ page }) => {
        await createKimpay(page, 'Form Test', 'Alice');
        await dismissInstallPrompt(page);
        await page.getByRole('link', { name: /add expense/i }).click();
        await expect(page).toHaveURL(/\/add$/);
        await expect(expenseSheet(page)).toBeVisible();
    });

    test('the icon follows the description until picked', async ({ page }) => {
        const icon = page.getByRole('button', { name: 'Choose an emoji' });
        await page.getByPlaceholder('What was it for?').fill('Pizza night');
        await expect(icon).toHaveText('🍕');
        await page.getByPlaceholder('What was it for?').fill('Train tickets');
        await expect(icon).toHaveText('🚆');
    });

    test('each setting is a line of the summary, changed in its panel', async ({ page, isMobile }) => {
        await page.getByPlaceholder('0.00').fill('30');
        const summary = page.getByRole('button', { name: /split equally/i });
        await expect(summary).toBeVisible();
        await summary.click();
        await expect(page.getByRole('radio', { name: 'Amounts' })).toBeVisible();
        await expect(expenseSheet(page).getByRole('heading', { name: 'Split' })).toBeVisible();

        // A panel has no footer (not the expense's Save): its chevron goes back.
        // Computers: the panel takes the right column only, Save stays.
        const sheet = expenseSheet(page);
        await expect(sheet.getByRole('button', { name: /save expense/i })).toHaveCount(isMobile ? 0 : 1);
        await sheet.getByRole('button', { name: 'Back' }).click();
        await expect(summary).toBeVisible();
        await expect(sheet.getByRole('button', { name: /save expense/i })).toBeVisible();

        // Back closes the panel, not the sheet.
        await summary.click();
        await page.goBack();
        await expect(summary).toBeVisible();
        await expect(page).toHaveURL(/\/add$/);

        // So does its OK button, and Escape. Over the summary (phones), the
        // panel has no close button: that one leaves the whole form.
        await summary.click();
        await expect(sheet.locator('header').getByRole('button', { name: 'Close' })).toHaveCount(isMobile ? 0 : 1);
        await sheet.getByRole('button', { name: 'OK' }).click();
        await expect(summary).toBeVisible();
        if (isMobile) {
            await summary.click();
            await expect(sheet.getByRole('radio', { name: 'Amounts' })).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(summary).toBeVisible();
            await expect(page).toHaveURL(/\/add$/);
        }
    });

    test('the date is picked in its panel, which closes once picked', async ({ page }) => {
        await expenseSheet(page).getByRole('button', { name: /^date/i }).click();
        const calendar = page.getByRole('group', { name: 'Date' });
        // Each day is named by its full date ("Tuesday, September 1, 2026"): the 1st shown.
        await calendar.locator('button[data-iso$="-01"]').first().click();
        await expect(calendar).toBeHidden();
        await expect(expenseSheet(page).getByRole('button', { name: /^date/i })).toBeVisible();
    });

    test('amounts of a split accept a decimal comma', async ({ page }) => {
        await page.getByPlaceholder('0.00').fill('30');
        await page.getByRole('button', { name: /split equally/i }).click();
        await page.getByRole('radio', { name: 'Amounts' }).click();
        const field = page.getByLabel('Share of Alice');
        await field.fill('10,5');
        await expect(field).toHaveValue('10,5');
    });

    test('a photo picker closed without a photo keeps the sheet open', async ({ page }) => {
        // What the browser sends when the picker is dismissed: a `cancel` that bubbles up.
        await expenseSheet(page).locator('input[type="file"][multiple]').dispatchEvent('cancel', { bubbles: true });
        await expect(expenseSheet(page)).toBeVisible();
        await expect(page).toHaveURL(/\/add$/);
    });

    test('the type comes first: money in is received by someone', async ({ page }) => {
        await page.getByRole('radio', { name: 'Money in' }).click();
        await expect(page.getByRole('button', { name: /^received by/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /^repeat/i })).toHaveCount(0);

        // A reimbursement: from one member to another, nothing else to say.
        await page.getByRole('radio', { name: 'Reimbursement' }).click();
        await expect(page.getByRole('button', { name: /^from/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /^for whom/i })).toHaveCount(0);
        await expect(page.getByText(/^Missing: amount, who it goes to/)).toBeVisible();
    });

    test('save and add another stays on an empty form', async ({ page }) => {
        await page.getByPlaceholder('What was it for?').fill('Coffee');
        await page.getByPlaceholder('0.00').fill('4.5');
        await page.getByRole('button', { name: 'Save and add another' }).click();

        // In the sheet itself: what is behind it is dimmed and out of reach.
        await expect(expenseSheet(page).getByText('Expense added!')).toBeVisible();
        await expect(page).toHaveURL(/\/add$/);
        await expect(page.getByPlaceholder('0.00')).toHaveValue('');
        await expect(page.getByPlaceholder('What was it for?')).toHaveValue('');

        // Nothing typed since: closing does not ask.
        await closeExpenseSheet(page);
        await expect(expenseSheet(page)).toBeHidden();
        await expect(page.getByText('Coffee')).toBeVisible();
    });

    test('closing with something typed asks first', async ({ page }) => {
        await page.getByPlaceholder('What was it for?').fill('Groceries');
        await closeExpenseSheet(page);

        const dialog = page.getByRole('dialog', { name: 'Discard this expense?' });
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Keep editing' }).click();
        await expect(page.getByPlaceholder('What was it for?')).toHaveValue('Groceries');

        await closeExpenseSheet(page);
        await dialog.getByRole('button', { name: 'Discard' }).click();
        await expect(expenseSheet(page)).toBeHidden();
        await expect(page).not.toHaveURL(/\/add$/);
    });

    test('what is typed is taken up again if the app is unloaded', async ({ page }) => {
        await page.getByPlaceholder('What was it for?').fill('Groceries');
        await page.getByPlaceholder('0.00').fill('12.5');
        // Another app comes in front, then the system unloads this one: the
        // page is gone without the form being closed.
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        const address = page.url();
        const again = await page.context().newPage();
        await again.goto(address);

        await expect(again.getByText('Draft restored')).toBeVisible();
        await expect(again.getByPlaceholder('What was it for?')).toHaveValue('Groceries');
        await expect(again.getByPlaceholder('0.00')).toHaveValue('12.5');
        await again.getByRole('button', { name: 'Clear' }).click();
        await expect(again.getByPlaceholder('What was it for?')).toHaveValue('');
    });

    test('back with something typed asks first', async ({ page }) => {
        await page.getByPlaceholder('What was it for?').fill('Groceries');
        await page.goBack();

        const dialog = page.getByRole('dialog', { name: 'Discard this expense?' });
        await dialog.getByRole('button', { name: 'Keep editing' }).click();
        await expect(page.getByPlaceholder('What was it for?')).toHaveValue('Groceries');
        await expect(page).toHaveURL(/\/add$/);

        await page.goBack();
        await dialog.getByRole('button', { name: 'Discard' }).click();
        await expect(expenseSheet(page)).toBeHidden();
        await expect(page).not.toHaveURL(/\/add$/);
    });

    test('opens over the expense list from its own address', async ({ page }) => {
        await closeExpenseSheet(page);
        await page.goto(`${page.url()}/add`);
        await expect(expenseSheet(page)).toBeVisible();
        await expect(page).toHaveURL(/\/add$/);

        // Back: the list it opened over.
        await closeExpenseSheet(page);
        await expect(page).toHaveURL(/\/k\/[a-z0-9]+\/?$/);
    });
});
