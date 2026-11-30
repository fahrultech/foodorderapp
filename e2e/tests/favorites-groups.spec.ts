import { expect, Page, test } from '@playwright/test';
import { signInUi } from '../helpers/fixtures';

/**
 * Session 155 — Phase 18 UX: favorites list polish. The /favorites list is
 * grouped per restaurant (linked section header + reused Menu.dishCount),
 * the honest empty card gets a stable testid, and each row mirrors the
 * storefront StockBadge pill (session 74). EN/ID chrome pinned.
 *
 * All row/group assertions run on fully intercepted payloads (same
 * doctrine as loading-skeletons): the tests are read-only, seed-safe and
 * deterministic — the seeded demo hearts never leak into the pins.
 */

const FAV_ROUTES = '**/api/users/me/favorites';

// Synthetic uuids the seed never creates (well-formed; the intercept covers
// every favorites read these tests make).
const DISH_RENDANG = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a';
const DISH_NASI = '1b1b1b1b-1b1b-4b1b-8b1b-1b1b1b1b1b1b';
const DISH_BIBIMBAP = '1c1c1c1c-1c1c-4c1c-8c1c-1c1c1c1c1c1c';
const REST_WARUNG = '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c';
const REST_SEOUL = '1d1d1d1d-1d1d-4d1d-8d1d-1d1d1d1d1d1d';

function favDish(
  id: string,
  name: string,
  restaurantId: string,
  restaurantName: string,
  stock: number | null,
  favoritedAt: string,
) {
  return {
    menuItemId: id,
    name,
    description: `Synthetic ${name} row (session 155 favorites grouping pass).`,
    priceCents: 15000,
    category: 'Mains',
    imageUrl: null,
    isAvailable: true,
    prepMinutes: 10,
    restaurantId,
    stock,
    restaurantName,
    restaurantSlug: restaurantId === REST_WARUNG ? 'warung-nusantara' : 'seoul-street',
    restaurantIsOpen: true,
    favoritedAt,
  };
}

// Array order = the API's createdAt DESC order. Warung owns the NEWEST two
// hearts, Seoul the oldest: section order must follow first-encounter
// (Warung first), which is deliberately NOT alphabetical ('Seoul' would
// sort first), pinning the newest-first grouping contract.
const GROUPED_PAYLOAD = JSON.stringify({
  items: [
    favDish(DISH_RENDANG, 'Rendang Grouping Twin', REST_WARUNG, 'Warung Nusantara', 0, '2026-11-06T10:00:00.000Z'),
    favDish(DISH_NASI, 'Nasi Goreng Low Stock Twin', REST_WARUNG, 'Warung Nusantara', 3, '2026-11-05T10:00:00.000Z'),
    favDish(DISH_BIBIMBAP, 'Bibimbap Unlimited Twin', REST_SEOUL, 'Seoul Street', null, '2026-11-04T10:00:00.000Z'),
  ],
  total: 3,
});

async function signInThenFulfill(page: Page, body: string, opts: { localeId?: boolean } = {}) {
  if (opts.localeId) {
    await page.context().addCookies([{ name: 'locale', value: 'id', url: page.url() || 'http://localhost:3000' }]);
  }
  await signInUi(page, 'demo@foodorder.app', { goto: '/login?next=%2Ffavorites' });
  await expect(page).toHaveURL(/\/favorites/);
  await page.route(FAV_ROUTES, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body }),
  );
  // Full reload: the app-wide FavoritesProvider re-boots and hits the route.
  await page.goto('/favorites');
}

test('EN: rows group per restaurant newest-first, with linked headers, counts and stock pills', async ({
  page,
}) => {
  await signInThenFulfill(page, GROUPED_PAYLOAD);

  const groups = page.getByTestId('favorites-restaurant-group');
  await expect(groups).toHaveCount(2);
  await expect(page.getByTestId('favorites-empty')).toHaveCount(0);
  await expect(page.getByTestId('favorites-skeleton')).toHaveCount(0);

  // Section ORDER is first-encounter of the newest-first rows: Warung
  // (newest hearts) before Seoul — not alphabetical.
  const warung = groups.nth(0);
  const seoul = groups.nth(1);
  await expect(warung.getByRole('heading', { level: 2 }).getByRole('link', { name: 'Warung Nusantara' })).toHaveAttribute(
    'href',
    `/restaurants/${REST_WARUNG}`,
  );
  await expect(warung.getByTestId('favorites-group-count')).toHaveText('2 dishes');
  await expect(seoul.getByRole('heading', { level: 2 }).getByRole('link', { name: 'Seoul Street' })).toHaveAttribute(
    'href',
    `/restaurants/${REST_SEOUL}`,
  );
  await expect(seoul.getByTestId('favorites-group-count')).toHaveText('1 dish');

  // Row headings dropped a level (h2 -> h3) so the restaurant header owns
  // h2; the storefront pill now renders on favorites rows too.
  await expect(warung.getByRole('heading', { level: 3, name: 'Rendang Grouping Twin' })).toBeVisible();
  await expect(warung.locator('li').filter({ hasText: 'Rendang Grouping Twin' }).getByTestId('stock-sold-out')).toHaveText(
    'Sold out',
  );
  await expect(warung.locator('li').filter({ hasText: 'Nasi Goreng Low Stock Twin' }).getByTestId('stock-low')).toHaveText(
    'Only 3 left',
  );
  // Unlimited (stock NULL) rows carry NO pill — the badge is strictly
  // server-value-derived.
  await expect(seoul.locator('li').filter({ hasText: 'Bibimbap Unlimited Twin' }).getByTestId(/stock-/)).toHaveCount(0);

  // Session-74 wire truth: the sold-out row's button is NOT an /Add/ match —
  // it swaps to the CartButton.soldOut label + add-sold-out testid, disabled.
  // So: two Add controls (in-stock rows), one disabled sold-out twin.
  await expect(page.getByRole('button', { name: /^Add( |$)/ })).toHaveCount(2);
  const soldOutBtn = page.getByTestId('add-sold-out');
  await expect(soldOutBtn).toHaveCount(1);
  await expect(soldOutBtn).toBeDisabled();
  await expect(soldOutBtn).toHaveText('Sold out');

  // Per-row meta kept the savedOn line (now the row's only stone-400 meta).
  await expect(warung.locator('li').filter({ hasText: 'Rendang Grouping Twin' }).getByText(/· saved /)).toBeVisible();
});

test('EN: honest empty card keeps its testid when the list is truly empty', async ({ page }) => {
  await signInThenFulfill(page, JSON.stringify({ items: [], total: 0 }));

  const empty = page.getByTestId('favorites-empty');
  await expect(empty).toHaveCount(1);
  await expect(empty).toContainText('Nothing saved');
  await expect(empty.getByRole('link', { name: 'Browse restaurants' })).toHaveAttribute('href', '/');
  await expect(page.getByTestId('favorites-groups')).toHaveCount(0);
  await expect(page.getByTestId('favorites-error')).toHaveCount(0);
});

test('ID: grouped chrome renders the localized header, counts and badges', async ({ page }) => {
  await page.goto('/');
  await signInThenFulfill(page, GROUPED_PAYLOAD, { localeId: true });

  await expect(page.getByRole('heading', { level: 1, name: 'Hidangan tersimpan' })).toBeVisible();
  const groups = page.getByTestId('favorites-restaurant-group');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0).getByTestId('favorites-group-count')).toHaveText('2 hidangan');
  await expect(groups.nth(1).getByTestId('favorites-group-count')).toHaveText('1 hidangan');
  await expect(groups.nth(0).getByTestId('stock-sold-out')).toHaveText('Habis');
  await expect(
    groups.nth(0).locator('li').filter({ hasText: 'Nasi Goreng Low Stock Twin' }).getByTestId('stock-low'),
  ).toHaveText('Tinggal 3 lagi');
  await expect(groups.nth(0).getByText(/· disimpan /).first()).toBeVisible();
});
