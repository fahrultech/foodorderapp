import { expect, test, type Page } from '@playwright/test';

/**
 * Kitchen-note length cap (roadmap Phase 22 #4, session 179): the wire
 * cap is CreateOrderDto ORDER_NOTE_MAX_LENGTH = 500, the DB column is
 * varchar(500) via CapOrderNote, and the checkout textarea carries the
 * matching `maxLength` attribute. This spec proves the CLIENT rung and
 * the full round trip:
 *
 *  1. the textarea advertises maxLength=500 (structural pin);
 *  2. real typing beyond it CLAMPS at 500 (browser enforcement — the
 *     reason we type instead of fill(), which sets the value directly);
 *  3. an exactly-500-char note places the order (201) and the receipt
 *     renders all 500 characters (checkout -> API -> entity -> receipt).
 *
 * Seed-fixed values: one Nasi Goreng Spesial $18.00 + $3.00 fee =
 * $21.00 — above Warung's $10.00 min (session-74 smoke doctrine).
 * File name sorts into the zz-* tail: it creates a guest order, so it
 * must run after the seed-absolute admin/owner-analytics counts.
 */

const NOTE_CHAR = 'x';
const CAP = 500;
const LONG_NOTE = NOTE_CHAR.repeat(CAP);
const OVER_NOTE = NOTE_CHAR.repeat(CAP + 20);

async function oneNasiGorengToCheckout(page: Page) {
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  const row = page
    .locator('div.divide-y > div', {
      has: page.getByRole('heading', { level: 3, name: 'Nasi Goreng Spesial' }),
    })
    .first();
  await row.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByRole('link', { name: /Checkout/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible();
  await page.getByPlaceholder('Jane Doe').fill('Note Cap E2E');
  await page.getByPlaceholder('+62 812 3456 7890').fill('+62 812 0000 9999');
  await page.getByPlaceholder('you@example.com').fill('note-cap-e2e@example.com');
  // Regex-prefix locator: the catalog placeholder ends with the actual
  // ellipsis codepoint, which the standing transcript-scan rule keeps out
  // of added lines (session-119).
  await page.getByPlaceholder(/^Street, number, city, landmarks/).fill('700 Clamp Lane, Jakarta');
}

test('checkout note field advertises the 500-char cap and clamps typed input', async ({
  page,
}) => {
  await oneNasiGorengToCheckout(page);
  const note = page.locator('#checkout-note');
  await expect(note).toHaveAttribute('maxlength', String(CAP));

  // pressSequentially drives real key events, so the BROWSER enforces
  // maxlength (fill() assigns the value and would bypass the clamp).
  await note.click();
  await note.pressSequentially(OVER_NOTE, { delay: 0 });
  await expect(note).toHaveValue(LONG_NOTE);
});

test('an exactly-500-char note round-trips through the receipt', async ({ page }) => {
  await oneNasiGorengToCheckout(page);
  await page.locator('#checkout-note').fill(LONG_NOTE);
  await page.getByRole('button', { name: /Place order — \$21\.00/ }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}\?code=FO-/);
  // The receipt's note paragraph renders the FULL 500 chars (the `note &&`
  // truthiness rung in ReceiptBody; a cap-clipped store would show less).
  const para = page.getByText(new RegExp(`${NOTE_CHAR}{${CAP}}`));
  await expect(para).toBeVisible();
  const text = await para.innerText();
  expect(text.split('').filter((c) => c === NOTE_CHAR).length).toBe(CAP);
});
