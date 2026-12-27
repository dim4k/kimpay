import { test, expect } from '@playwright/test';
import { addsMember, createKimpay, dismissInstallPrompt, switchIdentity } from './test-utils';

test.describe('Balance & Debts', () => {

  test.beforeEach(async ({ page }) => {
    await createKimpay(page, 'Balance Test', 'Payer');
    await dismissInstallPrompt(page);
  });

  test('Shows balanced state when no expenses', async ({ page }) => {
    // Add another participant (required to have someone to owe/be owed by)
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));
    await page.getByRole('textbox', { name: 'Add a name' }).fill('Other');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Other', { exact: true })).toBeVisible();

    // Navigate to balance page
    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();

    // With no expenses, should show "No expenses yet" empty state
    await expect(page.getByText(/no expenses/i)).toBeVisible({ timeout: 5000 });
  });

  test('Shows correct debt after shared expense', async ({ page }) => {
    // 1. First add another participant BEFORE creating expense
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));

    await page.getByRole('textbox', { name: 'Add a name' }).fill('Debtor');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Debtor', { exact: true })).toBeVisible();

    // 2. Add expense paid by Payer (me), shared with both
    await page.getByRole('link', { name: /expenses/i }).click();
    await page.getByRole('link', { name: /add expense/i }).click();

    await page.getByPlaceholder('What was it for?').fill('Test Expense');
    await page.getByPlaceholder('0.00').fill('100');

    // By default all participants should be selected
    await page.getByRole('button', { name: /save|enregistrer/i }).first().click();
    await expect(page.getByText('Test Expense')).toBeVisible();

    // 3. Go to balance
    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();

    // 4. Verify I am owed money (100/2 = 50) - look for transaction showing debt
    // Wait for balance to load and show debt summary
    await expect(page.getByTestId('debt-card')).toContainText('Debtor owes you', { timeout: 10000 });
    await expect(page.getByTestId('debt-card')).toContainText(/50[.,]00/);
  });

  test('Shows debt when I owe money', async ({ page }) => {
    // 1. Add another participant
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));

    await page.getByRole('textbox', { name: 'Add a name' }).fill('Rich Person');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Rich Person', { exact: true })).toBeVisible();

    // 2. Switch identity to Rich Person so they pay
    await switchIdentity(page, 'Rich Person');

    // 3. Add expense paid by Rich Person (now me), shared with both
    await page.getByRole('link', { name: /expenses/i }).click();
    await page.getByRole('link', { name: /add expense/i }).click();

    await page.getByPlaceholder('What was it for?').fill('Luxury Item');
    await page.getByPlaceholder('0.00').fill('200');

    await page.getByRole('button', { name: /save|enregistrer/i }).first().click();

    // 4. Switch back to Payer to see debt
    await switchIdentity(page, 'Payer');

    // 5. Go to balance
    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();
    await expect(page).toHaveURL(/\/balance/);

    // 6. Verify I owe money (200/2 = 100) - look for the specific "You owe" text
    await expect(page.getByTestId('debt-card')).toContainText('You owe Rich Person', { timeout: 10000 });
    await expect(page.getByTestId('debt-card')).toContainText(/100[.,]00/);
  });

  test('Records part of what is owed', async ({ page }) => {
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));
    await page.getByRole('textbox', { name: 'Add a name' }).fill('Debtor');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Debtor', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /expenses/i }).click();
    await page.getByRole('link', { name: /add expense/i }).click();
    await page.getByPlaceholder('What was it for?').fill('Dinner');
    await page.getByPlaceholder('0.00').fill('100');
    await page.getByRole('button', { name: /save expense/i }).first().click();
    await expect(page.getByText('Dinner')).toBeVisible();

    // Debtor owes 50 and pays 20 of it: 30 left.
    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();
    await page.getByRole('button', { name: 'Mark as paid back' }).click();
    const sheet = page.getByRole('dialog');
    const amount = sheet.getByLabel('Amount paid');
    await expect(amount).toHaveValue('50');
    await amount.fill('80');
    await expect(sheet.getByText('At most €50.00, the amount due.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Record' })).toBeDisabled();
    await amount.fill('20');
    await expect(sheet.getByText('€30.00 will remain to be settled.')).toBeVisible();

    // Paid yesterday, with the app's calendar: nothing after today.
    const dateRow = sheet.getByRole('button', { name: /^Date/ });
    await expect(dateRow).toContainText('Today');
    await dateRow.click();
    await expect(sheet.getByRole('button', { name: 'Next month' })).toBeDisabled();
    const now = new Date();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (tomorrow.getMonth() === now.getMonth()) await expect(sheet.locator(`[data-iso="${iso(tomorrow)}"]`)).toBeDisabled();
    if (yesterday.getMonth() !== now.getMonth()) await sheet.getByRole('button', { name: 'Previous month' }).click();
    await sheet.locator(`[data-iso="${iso(yesterday)}"]`).click();
    await expect(dateRow).toContainText('Yesterday');

    await sheet.getByRole('button', { name: 'Record' }).click();
    await expect(sheet).toBeHidden();

    await expect(page.getByTestId('debt-card')).toContainText('€30.00');

    // Recorded with the wrong amount: corrected from its line, not cancelled.
    await page.getByRole('navigation').getByRole('link', { name: /expenses/i }).click();
    await page.locator('[data-expense]', { hasText: 'Reimbursement' }).getByRole('button').first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit this reimbursement' }).click();
    const correction = page.getByRole('dialog', { name: 'Edit this reimbursement' });
    await expect(correction.getByLabel('Amount paid')).toHaveValue('20');
    await correction.getByLabel('Amount paid').fill('35');
    await correction.getByRole('button', { name: 'Save' }).click();
    await expect(correction).toBeHidden();
    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();
    await expect(page.getByText('€15.00').first()).toBeVisible();
  });

  test('Where the money went: a sheet per category, then its expenses', async ({ page }) => {
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));
    await page.getByRole('textbox', { name: 'Add a name' }).fill('Debtor');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Debtor', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /expenses/i }).click();
    for (const [description, amount] of [['Pizza night', '30'], ['Pizza lunch', '12'], ['Taxi', '20']] as const) {
      await page.getByRole('link', { name: /add expense/i }).click();
      await page.getByPlaceholder('What was it for?').fill(description);
      await page.getByPlaceholder('0.00').fill(amount);
      await page.getByRole('button', { name: /save expense/i }).first().click();
      await expect(page.getByText(description)).toBeVisible();
    }

    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();
    await expect(page.getByTestId('category-bar')).toHaveAttribute('aria-label', 'Food & drinks 68%, Transport 32%');

    // A row opens the category's sheet, not another page: the group's
    // spending, then my part of it.
    const food = page.getByRole('button', { name: /^Food & drinks/ });
    await food.click();
    const sheet = page.getByRole('dialog', { name: 'Food & drinks' });
    const amounts = sheet.getByTestId('category-amounts');
    await expect(sheet.getByRole('listitem').first()).toContainText('Pizza night');
    await expect(page).toHaveURL(/\/balance$/);
    await expect(amounts).toContainText('€42.00');
    await expect(amounts).toContainText('68% of spending');
    await expect(amounts).toContainText('My share: €21.00');

    // Then the list, on that category only.
    await sheet.getByRole('button', { name: 'See in the list (2)' }).click();
    await expect(page).not.toHaveURL(/\/balance/);
    await expect(page.locator('[data-expense]')).toHaveCount(2);
    await expect(page.getByText('Taxi')).toBeHidden();
  });

  test('The currency of the page is chosen in a sheet, with a search', async ({ page }) => {
    const url = page.url();
    await page.goto(url.replace(/\/?$/, '/members'));
    await page.getByRole('textbox', { name: 'Add a name' }).fill('Debtor');
    await addsMember(page, page.getByRole('button', { name: /add/i }));
    await expect(page.getByText('Debtor', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: /expenses/i }).click();
    await page.getByRole('link', { name: /add expense/i }).click();
    await page.getByPlaceholder('What was it for?').fill('Dinner');
    await page.getByPlaceholder('0.00').fill('100');
    await page.getByRole('button', { name: /save expense/i }).first().click();
    await expect(page.getByText('Dinner')).toBeVisible();

    await page.getByRole('navigation').getByRole('link', { name: /balance/i }).click();
    // The currency of the page, in its own sheet, found by its name.
    await page.getByRole('button', { name: /^Currency/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Currency' });
    await sheet.getByRole('searchbox').fill('dong');
    await sheet.getByRole('radio', { name: /VND/ }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: /^Currency/ })).toContainText('VND');
  });

});
