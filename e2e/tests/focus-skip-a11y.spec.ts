import { expect, test, type Page } from '@playwright/test';
import { API, bearer, loginToken, signInUi, WEB } from '../helpers/fixtures';

/**
 * Session 117 (Phase 11 UX): focus-visibility + skip-link audit.
 *
 * The product contract lives in ONE global CSS rule (app/globals.css):
 * every keyboard-reachable control gets a 2px solid brand outline with a
 * 2px offset under `:focus-visible` (light: brand-600 rgb(234,88,12),
 * dark: brand-500), and the root layout ships a `Common.skipToContent`
 * link that is sr-only until focused and moves document focus to
 * #main-content.
 *
 * These specs PIN that contract the keyboard way: every ring assertion is
 * earned by real Tab presses (never `.focus()` — programmatic focus does
 * not reliably match :focus-visible), walking tab order until the target
 * is active, then reading its computed outline. The suite stays read-only:
 * sign-ins and navigation only, no ORDER submits, seed-safe.
 *
 * Session 120 (Phase 12 UX) extended this file with the two halves the
 * audit named: (1) the DARK-theme swap — the `theme` cookie renders
 * html[data-theme='dark'] server-side and the same ring walk must then
 * read brand-500 rgb(249,115,22); (2) the mobile-only compact bottom bars
 * (use-compact-viewport furniture on /cart and /checkout) get a real
 * tab-order walk at 360x800: bar controls are the LAST stops before the
 * cycle wraps, adjacent in DOM order, and wear the ring; the bar surface
 * itself inverts under the dark theme (globals.css maps bg-white/90).
 *
 * Session 180 (Phase 22 UX) extends the 360x800 checkout walk to the two
 * rungs session 120 left guest-only: the SAVED-ADDRESS PICKER (signed-in
 * demo has the seeded Home(default)/Office book) and the PROMO LADDER.
 * Radio-group wire truth pinned here: a same-name radio group contributes
 * exactly ONE tab stop — the CHECKED input — and arrow keys move both
 * focus and selection inside the group (wrapping at the edge), prefilled
 * through the controlled onChange into the contact fields. The promo
 * Apply button is `disabled={!promoInput.trim()}`, so while the input is
 * empty it contributes NO stop (session-120 tail shape); typing one
 * inserts exactly one `button` stop between the promo input and the
 * sticky handle, which must stay LAST. Enter inside the promo input is
 * preventDefault'd into applyPromo (soft-200 preview — no ledger row, no
 * submit, no order created: the suite stays seed-safe). EN and ID legs
 * assert the identical stop shapes so locale chrome cannot reorder the
 * keyboard ladder.
 *
 * Session 232 (Phase 33 #3) adds the driver DETAIL page walk: the full
 * cycle now covers the /driver/[orderId] job card (back, pickup Maps CTA,
 * call), and pins the session-231 truth that the adopted route card is
 * real tab focus — the Leaflet container + zoom control + attribution
 * anchors ride inside the card and CLOSE the document tab order. The
 * CircleMarker paths are NOT stops (no tabindex on interactive SVG paths
 * in Leaflet 1.9). Read-only fixture (seeded FO-SEED3, viewed never
 * mutated), so the seed-absolute specs sorting later stay honest.
 *
 * Session 236 (Phase 34 #3) closes the keyboard-parity gap on the three
 * remaining customer surfaces: /favorites, /addresses, and the RECEIPT
 * page (OrderVerify island + rating card). Pure e2e, zero app diff — the
 * walker gained only PAGE-SCOPED naming branches (favorites-groups
 * heart/add/link, address-row buttons, review-rating radios), inert on
 * every older leg. All four legs stay read-only by construction: the
 * favorites walk rides an intercepted payload (group order is seed-timing
 * dependent — the favorites-groups doctrine), the address walk tabs
 * without ever activating a mutation button, and the receipt legs unlock
 * with GETs only; the rating card's form state rides an intercepted
 * empty /reviews/my (every seeded completed order is already reviewed),
 * a star is picked with ARROW KEYS, and Submit is never pressed.
 */

const RING_LIGHT = {
  style: 'solid',
  width: 2,
  color: 'rgb(234, 88, 12)', // brand-600 (light theme = suite default)
  offset: 2,
} as const;

const RING_DARK = {
  style: 'solid',
  width: 2,
  color: 'rgb(249, 115, 22)', // brand-500 on the dark canvas
  offset: 2,
} as const;

const RING = RING_LIGHT; // kept for the session-117 test bodies below

/** The server layout reads the `theme` cookie — set it context-side so
 *  even the first navigation SSRs html[data-theme]. */
async function setTheme(page: Page, value: 'light' | 'dark'): Promise<void> {
  await page.context().addCookies([{ name: 'theme', value, url: WEB }]);
}

/** Walk EXACTLY ONE full Tab cycle: land on the skip link first (it has a
 *  data-testid AND is `a[href="#main-content"]`, so it is named before any
 *  testid branch can mask it), keep pressing until focus cycles back to
 *  it, return the stops in order. Headless Chrome inserts a phantom `body`
 *  stop at the document edge (last focusable -> body -> skip link), so
 *  callers filter 'body' to read the real DOM tail. */
async function tabStopsCycle(page: Page, cap = 120): Promise<string[]> {
  await pressUntilFocused(page, 'a[href="#main-content"]');
  const stops: string[] = ['skip-link'];
  for (let i = 0; i < cap; i += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return 'body';
      if (el.matches('a[href="#main-content"]')) return 'skip-link';
      // Session-231 truth: the route card's Leaflet machinery IS tab
      // focus (Map.Keyboard sets container.tabIndex=0; zoom + attribution
      // are anchors inside it). Named before the generic branches so the
      // walk reads them as distinct stops instead of anonymous `div`/`a`.
      if (el.classList?.contains('leaflet-container')) return 'leaflet-container';
      if (el.classList?.contains('leaflet-control-zoom-in')) return 'zoom-in';
      if (el.classList?.contains('leaflet-control-zoom-out')) return 'zoom-out';
      if (el.closest?.('.leaflet-control-attribution')) return 'attribution-link';
      // Session-236 page-SCOPED naming (inert on every older leg): the
      // favorites ladder names its three control kinds inside the groups
      // container, the address book names row buttons by (row index,
      // button index), and the rating star group gets its own stop name.
      if (el.closest?.('[data-testid="favorites-groups"]')) {
        if (el.tagName === 'BUTTON' && el.hasAttribute('aria-pressed')) return 'fav-heart';
        if (el.tagName === 'BUTTON') return 'fav-add';
        if (el.tagName === 'A') return 'fav-link';
      }
      const addrRow = el.closest?.('[data-testid^="address-row-"]');
      if (addrRow && el.tagName === 'BUTTON') {
        const rows = addrRow.parentElement ? [...addrRow.parentElement.children] : [];
        return `addr${rows.indexOf(addrRow)}:${[...addrRow.querySelectorAll('button')].indexOf(el)}`;
      }
      if (el.matches?.('input[name="review-rating"]')) return 'rating-radio';
      const testid = el.getAttribute('data-testid');
      if (testid) return `testid:${testid}`;
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : '';
      return `${tag}${id}`;
    });
    if (name === 'skip-link') return stops;
    stops.push(name);
  }
  throw new Error(
    `Tab walk never wrapped back to the skip link within ${cap} presses; saw: ${stops
      .map((s, i) => `${i}:${s}`)
      .join(' ')}`,
  );
}

async function pressUntilFocused(page: Page, selector: string, cap = 80): Promise<void> {
  for (let i = 0; i < cap; i += 1) {
    await page.keyboard.press('Tab');
    const hit = await page.evaluate(
      (sel) => document.activeElement instanceof Element && document.activeElement.matches(sel),
      selector,
    );
    if (hit) return;
  }
  throw new Error(`Tab-walk never focused "${selector}" within ${cap} presses`);
}

async function ringOfFocused(page: Page) {
  return page.evaluate(() => {
    const s = getComputedStyle(document.activeElement as Element);
    return {
      style: s.outlineStyle,
      width: parseFloat(s.outlineWidth),
      color: s.outlineColor,
      offset: parseFloat(s.outlineOffset),
    };
  });
}

async function expectRing(
  page: Page,
  selector: string,
  ring: { style: string; width: number; color: string; offset: number } = RING,
): Promise<void> {
  await pressUntilFocused(page, selector);
  expect(await ringOfFocused(page)).toEqual(ring);
}

test('storefront ships a keyboard-discoverable skip link that moves focus to the content', async ({
  page,
}) => {
  await page.goto('/');

  // Tab #1 lands on the skip link and reveals it (sr-only -> visible chip).
  const link = page.locator('a[href="#main-content"]');
  await pressUntilFocused(page, 'a[href="#main-content"]');
  await expect(link).toBeVisible();
  await expect(link).toHaveText('Skip to content');
  // It is itself a control, so the same global ring applies to it.
  expect(await ringOfFocused(page)).toEqual(RING);

  // Enter hands document focus to <main id="main-content">, which must NOT
  // wear a ring of its own (it is the jump target, not a control).
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe('main-content');
  const mainOutline = await page.evaluate(() => {
    const s = getComputedStyle(document.getElementById('main-content') as Element);
    return s.outlineStyle;
  });
  expect(['none', 'auto']).toContain(mainOutline);

});

test('skip link label follows the locale (ID)', async ({ page }) => {
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto('/');
  await pressUntilFocused(page, 'a[href="#main-content"]');
  await expect(page.locator('a[href="#main-content"]')).toHaveText('Lewati ke konten');
});

test('owner dashboard controls get the visible keyboard ring', async ({ page }) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  await expect(page.getByRole('heading', { level: 1, name: 'Restaurant dashboard' })).toBeVisible();

  // Tab order runs header -> content; walk it once and ring-check three
  // distinct control kinds on this surface.
  await expectRing(page, 'header button'); // theme/locale switch buttons
  await expectRing(page, 'main label select'); // restaurant switcher
  await expectRing(page, 'main #status-tab-all'); // roving-tabindex ARIA tab
});

test('kitchen display controls get the visible keyboard ring', async ({ page }) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/kitchen' });
  await page.locator('[data-testid="kitchen-refresh"]').waitFor();
  await expectRing(page, 'main [data-testid="kitchen-refresh"]');
});

test('driver portal controls get the visible keyboard ring', async ({ page }) => {
  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await page.locator('[data-testid="driver-refresh"]').waitFor();
  await expectRing(page, 'main [data-testid="driver-refresh"]');
});

test('admin portal controls get the visible keyboard ring', async ({ page }) => {
  await signInUi(page, 'admin@foodorder.app', { goto: '/login?next=/admin' });
  await page.locator('main button').first().waitFor();
  await expectRing(page, 'main button');
});

test('dark theme cookie swaps the ring to brand-500 on the storefront', async ({ page }) => {
  await setTheme(page, 'dark');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // The first stop wears the swapped ring too, and so does the header.
  await pressUntilFocused(page, 'a[href="#main-content"]');
  expect(await ringOfFocused(page)).toEqual(RING_DARK);
  await expectRing(page, 'header button', RING_DARK);
});

test('dark theme ring holds on owner dashboard controls', async ({ page }) => {
  await setTheme(page, 'dark');
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectRing(page, 'main label select', RING_DARK);
  await expectRing(page, 'main #status-tab-all', RING_DARK);
});

test('mobile cart bar closes the tab order, rings both controls, inverts under dark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible();

  const dishRow = (name: string) =>
    page
      .locator('div.divide-y > div', { has: page.getByRole('heading', { level: 3, name }) })
      .first();
  // Same six-line recipe as mobile-cart-checkout: guarantees the document
  // scrolls, which is what makes "pinned" mean anything for the sticky bar.
  await dishRow('Es Teh Manis').getByRole('button', { name: /^Add( |$)/ }).click();
  const teh = dishRow('Es Teh Manis');
  await teh.getByRole('button', { name: /Large/ }).click();
  await teh.getByRole('button', { name: /^Add( |$)/ }).click();
  const teh2 = dishRow('Es Teh Manis');
  await teh2.getByRole('button', { name: /Jumbo/ }).click();
  await teh2.getByRole('button', { name: /^Add( |$)/ }).click();
  await dishRow('Nasi Goreng Spesial').getByRole('button', { name: /^Add( |$)/ }).click();
  const nasi = dishRow('Nasi Goreng Spesial');
  await nasi.getByRole('button', { name: /Extra egg/ }).click();
  await nasi.getByRole('button', { name: /^Add( |$)/ }).click();
  const nasi2 = dishRow('Nasi Goreng Spesial');
  await nasi2.getByRole('button', { name: /Extra egg/ }).click();
  await nasi2.getByRole('button', { name: /satay/ }).click();
  await nasi2.getByRole('button', { name: /^Add( |$)/ }).click();

  await page.getByRole('link', { name: /Cart/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your cart' })).toBeVisible();
  await expect(page.getByTestId('mobile-cart-bar')).toBeVisible();

  // Full-document cycle: starts at the skip link, ends where the DOM ends
  // (the footer ships no focusables; the desktop action row is
  // display:none at 360px so it contributes zero stops). Headless Chrome
  // inserts a phantom 'body' at the document edge — filtered out.
  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops[0], `cycle starts at the skip link: ${stops.join(' > ')}`).toBe('skip-link');
  expect(stops.slice(-2), `the bar must close the tab order: ${stops.join(' > ')}`).toEqual([
    'testid:mobile-cart-clear',
    'testid:mobile-checkout-cta',
  ]);

  // Both wear the light ring; one more Tab from clear lands exactly on the CTA.
  await expectRing(page, 'main [data-testid="mobile-cart-clear"]', RING_LIGHT);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe(
    'mobile-checkout-cta',
  );
  expect(await ringOfFocused(page)).toEqual(RING_LIGHT);

  // Focusing into the bar never un-sticks it: scrolled back to top, its
  // bottom edge still rides the viewport bottom.
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await page.getByTestId('mobile-cart-bar').boundingBox();
  expect(box, 'sticky bar must have a bounding box').not.toBeNull();
  expect(box!.y + box!.height).toBeGreaterThanOrEqual(796);
  expect(box!.y + box!.height).toBeLessThanOrEqual(801);

  // Dark half of the audit: the bar SURFACE inverts (globals.css maps
  // bg-white/90 to rgb(41,37,36)) and the ring follows --focus-ring.
  // Cart lines survive the reload in this context's localStorage.
  await setTheme(page, 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bar = page.getByTestId('mobile-cart-bar');
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(41, 37, 36)');
  await expectRing(page, 'main [data-testid="mobile-checkout-cta"]', RING_DARK);
});

test('mobile checkout: the sticky submit is the final tab stop, ringed, no submit pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  const dishRow = (name: string) =>
    page
      .locator('div.divide-y > div', { has: page.getByRole('heading', { level: 3, name }) })
      .first();
  await dishRow('Nasi Goreng Spesial').getByRole('button', { name: /^Add( |$)/ }).click(); // $18
  const teh = dishRow('Es Teh Manis');
  await teh.getByRole('button', { name: /Large/ }).click();
  await teh.getByRole('button', { name: /^Add( |$)/ }).click(); // +$7 ≥ $10 min

  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByTestId('mobile-checkout-cta').click();
  await expect(page.getByTestId('mobile-submit-bar')).toBeVisible();
  // Pricing settled → the bar CTA is ENABLED (canSubmit mirrors the in-form
  // button; a disabled button would silently drop out of the tab order).
  await expect(page.getByTestId('checkout-total')).not.toHaveText('—');
  await expect(page.getByTestId('mobile-submit-cta')).toBeEnabled();

  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  const idx = stops.indexOf('testid:mobile-submit-cta');
  expect(idx, `sticky submit present in the tab order: ${stops.join(' > ')}`).toBe(
    stops.length - 1,
  );
  // DOM truth: the in-form handle (checkout-submit) and the sticky handle
  // are the form's last two handles, separated only by the promo input of
  // the summary aside. The EMPTY promo keeps Apply disabled, and a
  // disabled button contributes NO stop. One flow, two handles, honest
  // order — keyboard users reach the sticky CTA last, exactly where it
  // sits visually.
  expect(stops.slice(-3), `tab order tail: ${stops.join(' > ')}`).toEqual([
    'testid:checkout-submit',
    'testid:checkout-promo-input',
    'testid:mobile-submit-cta',
  ]);

  await expectRing(page, 'main [data-testid="mobile-submit-cta"]', RING_LIGHT);
});

/** Ordered data-testid stop-names of the saved-address radios, DOM order.
 *  The API sorts the book `isDefault DESC, createdAt ASC`, so the seeded
 *  Home(default) row is the FIRST input and Office the second. */
async function addressRadioStops(page: Page): Promise<string[]> {
  return page.$$eval('input[name="saved-address"]', (els) =>
    els.map((e) => `testid:${e.getAttribute('data-testid')}`),
  );
}

async function activeRadioTestId(page: Page): Promise<string | null> {
  return page.evaluate(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement.getAttribute('data-testid')
      : null,
  );
}

/** Seed fixture math used by both legs: Nasi Goreng 1800 + Nasi +Extra egg
 *  2000 + Es Teh 500 = 4300; Warung fee 300 => total $46.00; WARUNGHEMAT
 *  (>= $30 at Warung, no caps) takes $5.00 => $41.00. */
async function addFourThreeHundredCart(page: Page) {
  const dishRow = (name: string) =>
    page
      .locator('div.divide-y > div', { has: page.getByRole('heading', { level: 3, name }) })
      .first();
  await dishRow('Nasi Goreng Spesial').getByRole('button', { name: /^Add( |$)/ }).click();
  const nasi = dishRow('Nasi Goreng Spesial');
  await nasi.getByRole('button', { name: /Extra egg/ }).click();
  await nasi.getByRole('button', { name: /^Add( |$)/ }).click();
  await dishRow('Es Teh Manis').getByRole('button', { name: /^Add( |$)/ }).click();
}

/** Drive a signed-in demo to /checkout with the 4300-cent Warung cart.
 *  Login and cart building run under EN chrome (session-92 rule: the
 *  localized header duplicates CTA words — add dishes BEFORE flipping the
 *  locale cookie, then navigate straight to /checkout; the cart lives in
 *  this context's localStorage). */
async function demoCartOnCheckout(page: Page) {
  await page.setViewportSize({ width: 360, height: 800 });
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible();
  await addFourThreeHundredCart(page);
  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByTestId('mobile-checkout-cta').click();
  await expect(page.getByTestId('checkout-address-picker')).toBeVisible();
  // Pricing settled => both submit handles are ENABLED (a disabled button
  // contributes no stop, which would fake the ladder assertions).
  await expect(page.getByTestId('checkout-total')).not.toHaveText('—');
  await expect(page.getByTestId('mobile-submit-cta')).toBeEnabled();
}

test('mobile checkout (signed-in EN): address picker + promo ladder own the full cycle', async ({
  page,
}) => {
  await demoCartOnCheckout(page);

  // Precondition: the default row is pre-checked (and its text prefilled
  // the manual fields) — this is what makes it the group's tab stop.
  const [homeStop, officeStop] = await addressRadioStops(page);
  expect(homeStop).toMatch(/^testid:checkout-address-/);
  expect(officeStop).toMatch(/^testid:checkout-address-/);
  await expect(page.locator('input[name="saved-address"]').first()).toBeChecked();

  // ---- Walk A: picker in, promo EMPTY => Apply is disabled, no stop.
  const stopsA = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stopsA[0], `cycle starts at the skip link: ${stopsA.join(' > ')}`).toBe('skip-link');
  // One stop for the whole radio group, riding the CHECKED input.
  expect(
    stopsA.filter((s) => /^testid:checkout-address-/.test(s)),
    `radio group = one tab stop (the checked one): ${stopsA.join(' > ')}`,
  ).toEqual([homeStop]);
  // The picker-to-submit slice is fully pinned, no phantom stops:
  // radio, manual-entry button, edit link, five fields, in-form submit.
  const iA = stopsA.indexOf(homeStop);
  expect(stopsA.slice(iA, iA + 9), `picker slice: ${stopsA.join(' > ')}`).toEqual([
    homeStop,
    'button', // Enter details manually instead
    'a', // Edit saved addresses -> /addresses
    'input#checkout-name',
    'input#checkout-phone',
    'input#checkout-email',
    'textarea#checkout-address',
    'textarea#checkout-note',
    'testid:checkout-submit',
  ]);
  // Empty promo => the disabled Apply contributes NOTHING between the
  // promo input and the sticky handle, which closes the order.
  const jA = stopsA.indexOf('testid:checkout-promo-input');
  expect(stopsA.slice(jA), `inert Apply skipped: ${stopsA.join(' > ')}`).toEqual([
    'testid:checkout-promo-input',
    'testid:mobile-submit-cta',
  ]);
  expect(stopsA.at(-1)).toBe('testid:mobile-submit-cta');

  // ---- Radio-group keyboard rung: arrows move focus + selection + prefill.
  await pressUntilFocused(page, 'input[name="saved-address"]:checked');
  expect(await ringOfFocused(page), 'checked radio wears the ring').toEqual(RING_LIGHT);
  await page.keyboard.press('ArrowDown'); // Home -> Office
  expect(await activeRadioTestId(page)).toBe(officeStop.replace('testid:', ''));
  expect(await ringOfFocused(page), 'the moved radio wears the ring too').toEqual(RING_LIGHT);
  await expect(page.locator('#checkout-address')).toHaveValue(
    'SCBD Lot 12, Jl. Jend. Sudirman Kav. 52, Jakarta',
  );

  // ---- Walk B: the group's ONE stop followed the checked radio.
  const stopsB = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(
    stopsB.filter((s) => /^testid:checkout-address-/.test(s)),
    `tab stop rides the newly checked radio: ${stopsB.join(' > ')}`,
  ).toEqual([officeStop]);
  expect(stopsB.at(-1)).toBe('testid:mobile-submit-cta');

  // Arrow-wrap at the group edge lands back on Home and re-prefills it.
  await pressUntilFocused(page, 'input[name="saved-address"]:checked');
  await page.keyboard.press('ArrowDown'); // Office -> Home (Chromium wraps)
  expect(await activeRadioTestId(page)).toBe(homeStop.replace('testid:', ''));
  await expect(page.locator('#checkout-address')).toHaveValue('Jl. Sudirman No. 1, Jakarta');

  // ---- Promo ladder: typing ONE enabled stop between input and handle.
  await page.getByTestId('checkout-promo-input').fill('WARUNGHEMAT');
  const stopsC = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  const jC = stopsC.indexOf('testid:checkout-promo-input');
  expect(stopsC.slice(jC), `typed Apply is a live stop: ${stopsC.join(' > ')}`).toEqual([
    'testid:checkout-promo-input',
    'button', // Apply (no id/testid — named by tag)
    'testid:mobile-submit-cta',
  ]);
  expect(stopsC.at(-1)).toBe('testid:mobile-submit-cta');

  // Enter INSIDE the input is the promo rung, not a form submit
  // (onKeyDown preventDefault): the preview folds $46.00 -> $41.00 and
  // the URL must still be /checkout — no order was created.
  await pressUntilFocused(page, '#checkout-promo-code');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('checkout-promo-label')).toBeVisible();
  await expect(page.getByTestId('checkout-total')).toHaveText('$41.00');
  expect(page.url()).toContain('/checkout');
  // One Tab from the input is the now-Applied button: the keyboard user
  // never had to leave the summary column, and it still rings.
  await page.keyboard.press('Tab');
  expect(await activeRadioTestId(page)).toBe(null);
  expect(
    await page.evaluate(() => document.activeElement?.textContent?.trim()),
  ).toBe('Applied');
  expect(await ringOfFocused(page)).toEqual(RING_LIGHT);
});

test('mobile checkout ID: identical picker + promo ladder stop shapes under localized chrome', async ({
  page,
}) => {
  await demoCartOnCheckout(page);

  // Flip to ID AFTER login + cart building, then straight to /checkout
  // (same context, localStorage cart survives the navigation).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto('/checkout');
  await expect(page.getByTestId('checkout-address-picker')).toBeVisible();
  // Localized picker chrome (the keys are ID-catalog verified, exact).
  await expect(page.getByText('Kirim ke alamat tersimpan', { exact: true })).toBeVisible();
  await expect(page.getByText('Isi detail secara manual', { exact: true })).toBeVisible();
  await expect(page.getByTestId('checkout-total')).not.toHaveText('—');
  await expect(page.getByTestId('mobile-submit-cta')).toBeEnabled();

  const [homeStop, officeStop] = await addressRadioStops(page);
  await expect(page.locator('input[name="saved-address"]').first()).toBeChecked();

  // ---- Empty-promo walk: same pinned stop shape as EN, Apply inert.
  const stopsA = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stopsA.filter((s) => /^testid:checkout-address-/.test(s))).toEqual([homeStop]);
  const iA = stopsA.indexOf(homeStop);
  expect(stopsA.slice(iA, iA + 9), `picker slice: ${stopsA.join(' > ')}`).toEqual([
    homeStop,
    'button', // Isi detail secara manual
    'a', // Ubah alamat tersimpan
    'input#checkout-name',
    'input#checkout-phone',
    'input#checkout-email',
    'textarea#checkout-address',
    'textarea#checkout-note',
    'testid:checkout-submit',
  ]);
  const jA = stopsA.indexOf('testid:checkout-promo-input');
  expect(stopsA.slice(jA), `inert Apply skipped: ${stopsA.join(' > ')}`).toEqual([
    'testid:checkout-promo-input',
    'testid:mobile-submit-cta',
  ]);
  expect(stopsA.at(-1)).toBe('testid:mobile-submit-cta');

  // ---- Arrow rung is locale-independent: Office check + prefill + ring.
  await pressUntilFocused(page, 'input[name="saved-address"]:checked');
  expect(await ringOfFocused(page)).toEqual(RING_LIGHT);
  await page.keyboard.press('ArrowDown');
  expect(await activeRadioTestId(page)).toBe(officeStop.replace('testid:', ''));
  await expect(page.locator('#checkout-address')).toHaveValue(
    'SCBD Lot 12, Jl. Jend. Sudirman Kav. 52, Jakarta',
  );

  // ---- Typed promo inserts the localized Apply stop; sticky stays last.
  await page.getByTestId('checkout-promo-input').fill('WARUNGHEMAT');
  const stopsC = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  const jC = stopsC.indexOf('testid:checkout-promo-input');
  expect(stopsC.slice(jC), `typed Apply is a live stop: ${stopsC.join(' > ')}`).toEqual([
    'testid:checkout-promo-input',
    'button',
    'testid:mobile-submit-cta',
  ]);
  expect(stopsC.at(-1)).toBe('testid:mobile-submit-cta');

  // The Apply stop reads the localized label and rings — no submit pressed.
  await pressUntilFocused(page, '#checkout-promo-code');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Pakai');
  expect(await ringOfFocused(page)).toEqual(RING_LIGHT);
  expect(page.url()).toContain('/checkout');
});

/**
 * Session 232 (Phase 33 #3) — the driver DETAIL surface keyboard walk.
 *
 * Sessions 225-231 shaped this page (job cards, the live re-read, the
 * adopted in-app route card) but NOTHING walked it: the file only pinned
 * the driver INBOX ring. This leg closes that gap with the session-120
 * full-cycle contract — anchor ON the skip link, filter the phantom body
 * stop — and pins the shape session 231 shipped: the Leaflet machinery IS
 * genuine tab focus. Map.Keyboard stamps container.tabIndex=0, and the
 * zoom control + both attribution anchors ride inside it, so the route
 * card CLOSES the document tab order (the footer ships no focusables —
 * the walk wraps straight back to the skip link from the last attribution
 * link). CircleMarker paths are NOT stops (interactive SVG paths carry no
 * tabindex in Leaflet 1.9 — the session-102 "Enter on a path" truth from
 * the other side).
 *
 * Ring truth MEASURED, not assumed: the three product CTAs, the zoom
 * anchor and the attribution anchors wear the exact global contract (2px
 * solid brand-600, offset 2). The container wears the same ring at offset
 * 1 — leaflet.css's `.leaflet-container { outline-offset: 1px }` (its
 * "visual tweaks" block, shipped with the lazy chunk, later in the
 * cascade) overrides the global rule's OFFSET ONLY. The visible ring is
 * intact, so this is a documented third-party deviation, not a focus bug;
 * pinning the exact computed value keeps a future regression (ring GONE)
 * loud.
 *
 * READ-ONLY by construction: the seeded driver job (FO-SEED3, preparing,
 * Warung on-map, NO drop-off snapshot) is only VIEWED — the detail surface
 * is a pure refetch read (session 226). Zero order creates, zero status
 * flips, no registrations, no payments: the seed-absolute specs that sort
 * later (zz-driver-portal consumes FO-SEED3) ride an untouched DB.
 */
test('driver order detail: one full tab cycle walks the job card CTAs and the map region in DOM order, every stop ringed', async ({ page, request }) => {
  test.setTimeout(120_000);
  const driverToken = await loginToken(request, 'driver@foodorder.app');
  const list = await (
    await request.get(`${API}/driver/orders`, { headers: bearer(driverToken) })
  ).json();
  const job = list.items.find((o: { code: string }) => o.code === 'FO-SEED3');
  expect(job, 'seed fixture: FO-SEED3 rides the demo driver inbox').toBeTruthy();

  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await page.goto(`/driver/${job.id}`);
  await expect(page.getByTestId('driver-detail-code')).toContainText('FO-SEED3');
  // The lazy route card must be FULLY mounted before the walk: its
  // container + controls are tab stops since session 231.
  const card = page.getByTestId('driver-detail-route-map');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('.leaflet-container')).toHaveCount(1);
  // Warung is seeded on-map so the pickup CTA is live; FO-SEED3 ships no
  // drop-off snapshot, so the drop-off CTA is ABSENT (never fabricated,
  // session-160) — and contributes no stop to the walk.
  await expect(page.getByTestId('driver-detail-pickup-maps')).toHaveCount(1);
  await expect(page.getByTestId('driver-detail-dropoff-maps')).toHaveCount(0);

  // ---- Full cycle: skip link first, then header stops, then the card
  // ladder in DOM order, then the map region closing the document.
  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops[0], `cycle starts at the skip link: ${stops.join(' > ')}`).toBe('skip-link');
  const i = stops.indexOf('testid:driver-detail-back');
  expect(i, `detail stops present: ${stops.join(' > ')}`).toBeGreaterThan(0);
  expect(
    stops.slice(i),
    `card CTAs then map region then the wrap: ${stops.join(' > ')}`,
  ).toEqual([
    'testid:driver-detail-back',
    'testid:driver-detail-pickup-maps',
    'testid:driver-detail-call',
    'leaflet-container',
    'zoom-in',
    'zoom-out',
    'attribution-link',
    'attribution-link',
  ]);

  // ---- Ring contract, earned by real Tab presses (never .focus()): the
  // product CTAs + zoom + attribution wear the global ring; the Leaflet
  // container wears it at its own offset (documented above).
  await expectRing(page, 'main [data-testid="driver-detail-back"]', RING_LIGHT);
  await expectRing(page, 'main [data-testid="driver-detail-pickup-maps"]', RING_LIGHT);
  await expectRing(page, 'main [data-testid="driver-detail-call"]', RING_LIGHT);
  await expectRing(page, 'main .leaflet-container', { ...RING_LIGHT, offset: 1 });
  await expectRing(page, 'main .leaflet-control-zoom-in', RING_LIGHT);
  await expectRing(page, 'main .leaflet-control-attribution a', RING_LIGHT);

  // A keyboard-only walk mutates NOTHING: same job still on screen, the
  // seeded status untouched for the specs that sort later.
  expect(page.url()).toContain(`/driver/${job.id}`);
  await expect(page.getByTestId('driver-detail-status')).toHaveText('Ready for pickup');
});

/**
 * Session 236 (Phase 34 #3) — /favorites full-cycle keyboard parity.
 *
 * The walk rides an INTERCEPTED favorites payload (the favorites-groups
 * doctrine, session 155): three seeded hearts land in one seed millisecond,
 * so the API's createdAt DESC ordering — and with it the section order and
 * row order — is seed-timing dependent. The intercept makes the ladder
 * deterministic WITHOUT touching the DB: zero POST/DELETE ever fires (the
 * heart is only tabbed, never clicked), so the seeded hearts ride on for
 * every spec that reads them.
 *
 * Pinned shape: per group exactly ONE `fav-link` (the section header) then
 * per row the DOM pair `fav-heart` (FavoriteButton, the aria-pressed rung)
 * followed by `fav-add` (the option-less AddToCart twin toMenuItem builds)
 * — first-encounter group order, rows newest-first. Every stop wears the
 * global ring.
 */
const FAV_WARUNG = '4a4a4a4a-4a4a-4a4a-8a4a-4a4a4a4a4a4a';
const FAV_SEOUL = '5b5b5b5b-5b5b-5b5b-8b5b-5b5b5b5b5b5b';

function favRow(id: string, name: string, rid: string, rname: string, slug: string, at: string) {
  return {
    menuItemId: id,
    name,
    description: `Synthetic ${name} row (session 236 keyboard-parity walk).`,
    priceCents: 1500,
    category: 'Mains',
    imageUrl: null,
    isAvailable: true,
    prepMinutes: 10,
    restaurantId: rid,
    stock: 3,
    restaurantName: rname,
    restaurantSlug: slug,
    restaurantIsOpen: true,
    favoritedAt: at,
  };
}

test('favorites (signed-in EN): the grouped heart ladder walks the full cycle in first-encounter order, every stop ringed', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Registered BEFORE sign-in: the app-wide FavoritesProvider fetches the
  // moment the session flips to signedIn, which happens on /login.
  const items = [
    favRow('6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c01', 'Rendang Keyboard Twin', FAV_WARUNG, 'Warung Nusantara', 'warung-nusantara', '2026-12-01T10:00:00.000Z'),
    favRow('6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c02', 'Nasi Goreng Keyboard Twin', FAV_WARUNG, 'Warung Nusantara', 'warung-nusantara', '2026-11-30T10:00:00.000Z'),
    favRow('6c6c6c6c-6c6c-4c6c-8c6c-6c6c6c6c6c03', 'Tteokbokki Keyboard Twin', FAV_SEOUL, 'Seoul Street', 'seoul-street', '2026-11-29T10:00:00.000Z'),
  ];
  await page.route('**/api/users/me/favorites', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items, total: items.length }),
    }),
  );
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto('/favorites');
  await expect(page.getByTestId('favorites-groups')).toBeVisible();

  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops[0], `cycle starts at the skip link: ${stops.join(' > ')}`).toBe('skip-link');
  // The ladder the page ships: Warung (newest two hearts) then Seoul.
  const ladder = stops.filter((s) => s.startsWith('fav-'));
  expect(ladder, `group ladder in DOM order: ${stops.join(' > ')}`).toEqual([
    'fav-link',
    'fav-heart',
    'fav-add',
    'fav-heart',
    'fav-add',
    'fav-link',
    'fav-heart',
    'fav-add',
  ]);
  // Nothing follows the groups before the document wraps: the last real
  // stop IS the final Add button (footer ships no focusables).
  expect(stops.at(-1)).toBe('fav-add');

  // ---- Rings, earned by real Tab presses (never .focus()).
  const group = (n: number) =>
    `main [data-testid="favorites-groups"] > section:nth-of-type(${n})`;
  await expectRing(page, `${group(1)} h2 a`, RING_LIGHT);
  await expectRing(page, `${group(1)} > ul > li:nth-of-type(1) button[aria-pressed]`, RING_LIGHT);
  await expectRing(
    page,
    `${group(1)} > ul > li:nth-of-type(1) button:not([aria-pressed])`,
    RING_LIGHT,
  );
  await expectRing(page, `${group(2)} h2 a`, RING_LIGHT);
  await expectRing(page, `${group(2)} > ul > li button[aria-pressed]`, RING_LIGHT);
  await expectRing(page, `${group(2)} > ul > li button:not([aria-pressed])`, RING_LIGHT);

  // Read-only proof: the walk clicked NOTHING — we are still on /favorites
  // (no heart toggled away, no cart line added).
  expect(page.url()).toContain('/favorites');
});

/**
 * Session 236 (Phase 34 #3) — /addresses full-cycle keyboard parity.
 *
 * The seeded two-row book (Home default + Office) is fully deterministic
 * (API sort isDefault DESC, createdAt ASC), so this leg rides the LIVE
 * seed — and the walk never ACTIVATES anything: a tab pass cannot delete,
 * re-default or open the edit form, so the book rides on untouched for the
 * checkout picker legs and every spec that pins the two-address fixture.
 *
 * Pinned shape: the header `Add address` button opens the main run
 * (generic `button` — no testid on it, named by position), then per row
 * the button column in DOM order: Home = Edit, Delete (the default row
 * ships NO Make-default rung — the exactly-one-default shape is part of
 * the pinned count), Office = Edit, Make default, Delete. The last row
 * button is the document's LAST stop (footer ships no focusables).
 */
test('addresses (signed-in EN): the book ladder Add -> Home -> Office owns the document tail, every stop ringed', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto('/addresses');
  const rows = page.locator('main ul > li[data-testid^="address-row-"]');
  await expect(rows).toHaveCount(2);
  // The structural pre-check the stop count rides on: 2 buttons on the
  // default row, 3 on the non-default one.
  await expect(rows.nth(0).locator('button')).toHaveCount(2);
  await expect(rows.nth(1).locator('button')).toHaveCount(3);

  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops[0], `cycle starts at the skip link: ${stops.join(' > ')}`).toBe('skip-link');
  const i = stops.findIndex((s) => s.startsWith('addr'));
  expect(i, `row buttons present: ${stops.join(' > ')}`).toBeGreaterThan(0);
  expect(
    stops.slice(i - 1),
    `Add opens the run, rows follow in book order: ${stops.join(' > ')}`,
  ).toEqual(['button', 'addr0:0', 'addr0:1', 'addr1:0', 'addr1:1', 'addr1:2']);
  expect(stops.at(-1), 'the last Delete closes the document').toBe('addr1:2');

  // ---- Rings along the same ladder.
  await expectRing(page, 'main section > div:first-child > button', RING_LIGHT);
  await expectRing(page, 'main ul > li:nth-of-type(1) div:last-child button:nth-of-type(1)', RING_LIGHT);
  await expectRing(page, 'main ul > li:nth-of-type(1) div:last-child button:nth-of-type(2)', RING_LIGHT);
  await expectRing(page, 'main ul > li:nth-of-type(2) div:last-child button:nth-of-type(1)', RING_LIGHT);
  await expectRing(page, 'main ul > li:nth-of-type(2) div:last-child button:nth-of-type(2)', RING_LIGHT);
  await expectRing(page, 'main ul > li:nth-of-type(2) div:last-child button:nth-of-type(3)', RING_LIGHT);

  // Read-only proof: still the read view, both rows intact.
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('address-form-save')).toHaveCount(0);
});

/**
 * Session 236 (Phase 34 #3) — the RECEIPT unlock: OrderVerify island walk.
 *
 * A guest staring at the bare `/orders/<uuid>` 404-card gets the two
 * session-76 keys in ONE input ladder: `input#order-verify-email` + the
 * Unlock submit + the back-to-restaurants link. This leg pins that whole
 * cycle, then walks BOTH proof rungs:
 *  - a WRONG email answers the no-existence oracle (the inline failure
 *    adds NO stop — the ladder shape is byte-identical mid-failure, and a
 *    keyboard user keeps focus on the button: the session-184 aria-disabled
 *    conversion pays off here, no native disabled drop);
 *  - the CORRECT seeded proof reloads the live receipt (a pure GET — zero
 *    writes), and the guest receipt tail is walked too: the Leaflet route
 *    card closes the top, then the rating sign-in prompt, Order more, and
 *    the Order-again button as the document's LAST stop.
 * Fixture: FO-SEED9 (demo-owned, completed, Warung on-map, no drop-off
 * coords snapshot -> single-pin render).
 */
test('receipt unlock (guest): the OrderVerify island owns the card tail; wrong proof keeps it, right proof walks the receipt', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const mine = await (
    await request.get(`${API}/orders/my?limit=50`, { headers: bearer(demoToken) })
  ).json();
  const order = mine.items.find((o: { code: string }) => o.code === 'FO-SEED9');
  expect(order, 'seed fixture: FO-SEED9 rides the demo history').toBeTruthy();

  // Guest context (fresh fixtures): the bare uuid alone 404s -> island.
  await page.goto(`/orders/${order.id}`);
  await expect(page.getByTestId('order-verify-failed')).toHaveCount(0);
  await expect(page.locator('#order-verify-email')).toBeVisible();

  const islandTail = ['input#order-verify-email', 'button', 'a'];
  const stops = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops[0], `cycle starts at the skip link: ${stops.join(' > ')}`).toBe('skip-link');
  const i = stops.indexOf('input#order-verify-email');
  expect(i, `island input in the tab order: ${stops.join(' > ')}`).toBeGreaterThan(0);
  expect(stops.slice(i), `input -> Unlock -> back link -> wrap: ${stops.join(' > ')}`).toEqual(
    islandTail,
  );

  // Rings on all three stops.
  await expectRing(page, '#order-verify-email', RING_LIGHT);
  await expectRing(page, 'main form button[type="submit"]', RING_LIGHT);
  await expectRing(page, 'main a[href="/"]', RING_LIGHT);

  // ---- Wrong proof: the honest nothing-unlocked alert adds NO stop and
  // the ladder shape is UNCHANGED mid-failure (focus never dropped — the
  // button rides aria-disabled while busy, session 184).
  await pressUntilFocused(page, '#order-verify-email');
  await page.keyboard.type('wrong@example.com');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('order-verify-failed')).toBeVisible();
  expect(page.url()).toBe(`${WEB}/orders/${order.id}`);
  const stops2 = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(stops2.slice(stops2.indexOf('input#order-verify-email'))).toEqual(islandTail);

  // ---- Correct proof (the stored seed email): router.replace reloads the
  // SSR receipt. GET-only — the island reads, it never writes.
  await pressUntilFocused(page, '#order-verify-email');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('demo@foodorder.app');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('payment-panel')).toBeVisible({ timeout: 15_000 });
  expect(page.url()).toContain(`?email=demo%40foodorder.app`);
  // The lazy route card must be FULLY mounted before the walk: its
  // container + controls are tab stops (session-231 truth). Warung is
  // on-map; FO-SEED9 has no drop-off coords snapshot -> single pin.
  const map = page.getByTestId('route-map');
  await expect(map.locator('.leaflet-container')).toHaveCount(1);
  await expect(page.getByTestId('route-map-dropoff-pin')).toHaveCount(0);

  // The guest receipt tail: the map region closes the progress card, the
  // rating prompt (guest -> sign-in link), Order more, then Order-again.
  const stops3 = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  const j = stops3.indexOf('leaflet-container');
  expect(j, `route card mounted before the walk: ${stops3.join(' > ')}`).toBeGreaterThan(0);
  expect(
    stops3.slice(j),
    `map region -> prompt -> orderMore -> order-again closes the doc: ${stops3.join(' > ')}`,
  ).toEqual([
    'leaflet-container',
    'zoom-in',
    'zoom-out',
    'attribution-link',
    'attribution-link',
    'a',
    'a',
    'testid:order-again-FO-SEED9',
  ]);
});

/**
 * Session 236 (Phase 34 #3) — the rating card keyboard ladder on the
 * receipt (session-81 star-radios rung, never walked until now).
 *
 * Every seeded completed order ALREADY carries a review, so the unrated
 * FORM state rides on an intercepted empty /reviews/my — the portal-states
 * doctrine (200-fulfill the envelope): the card's own client fetch answers
 * the honest "not reviewed yet" shape without writing a row. (The stub is
 * page-local; no other spec sees it.)
 *
 * Pinned ladder, live-measured: with NO radio checked the star group still
 * contributes EXACTLY ONE stop — Chromium puts the sequential-navigation
 * entry on the FIRST radio (the session-180 checked-radio rule's other
 * half) — then the comment textarea, and the native-disabled
 * (`!draft` validity rung, session 192) Submit contributes NO stop yet.
 * Arrow keys move focus + selection AND wrap at the group edge; a picked
 * star flips Submit enabled, which WIDENS the ladder by exactly one stop
 * between the textarea and the orderMore link. Submit is never pressed:
 * no POST /reviews, the rating corpus rides on untouched.
 */
test('receipt rating card (signed-in, unrated): one radio-group stop, arrows pick, Submit widens the ladder — every rung ringed', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const mine = await (
    await request.get(`${API}/orders/my?limit=50`, { headers: bearer(demoToken) })
  ).json();
  const order = mine.items.find((o: { code: string }) => o.code === 'FO-SEED10');
  expect(order, 'seed fixture: FO-SEED10 (completed, Seoul Street on-map)').toBeTruthy();

  await page.route('**/api/reviews/my', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], total: 0 }),
    }),
  );
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto(`/orders/${order.id}?email=demo%40foodorder.app`);
  await expect(page.getByTestId('payment-panel')).toBeVisible();
  const card = page.getByTestId('route-map');
  await expect(card.locator('.leaflet-container')).toHaveCount(1);
  // No drop-off coords on the seeded row -> the second pin stays absent.
  await expect(page.getByTestId('route-map-dropoff-pin')).toHaveCount(0);
  await expect(page.locator('input[name="review-rating"]')).toHaveCount(5);
  await expect(page.locator('#review-comment')).toBeVisible();

  // ---- Walk A: unrated shape — group=1 stop, disabled Submit=0 stops.
  const stopsA = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  expect(
    stopsA.filter((s) => s === 'rating-radio'),
    `star group contributes ONE stop: ${stopsA.join(' > ')}`,
  ).toHaveLength(1);
  expect(
    stopsA.filter((s) => s === 'testid:rate-submit'),
    `native-disabled Submit drops out of the tab order: ${stopsA.join(' > ')}`,
  ).toHaveLength(0);
  const k = stopsA.indexOf('leaflet-container');
  expect(k, `route card closes before the form: ${stopsA.join(' > ')}`).toBeGreaterThan(0);
  expect(
    stopsA.slice(k),
    `map region -> star group -> textarea -> orderMore -> order-again: ${stopsA.join(' > ')}`,
  ).toEqual([
    'leaflet-container',
    'zoom-in',
    'zoom-out',
    'attribution-link',
    'attribution-link',
    'rating-radio',
    'textarea#review-comment',
    'a',
    'testid:order-again-FO-SEED10',
  ]);

  // ---- Arrow rung: no radio is checked, so Tab lands on the FIRST one;
  // Arrows move focus + selection together and WRAP at the group edge.
  await pressUntilFocused(page, 'main input[name="review-rating"]');
  const activeStar = () =>
    page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value ?? null);
  expect(await activeStar(), 'unchecked group starts on the first radio').toBe('1');
  expect(await ringOfFocused(page), 'the star radio wears the ring').toEqual(RING_LIGHT);
  await page.keyboard.press('ArrowDown'); // 1 -> 2
  expect(await activeStar()).toBe('2');
  expect(await ringOfFocused(page), 'the moved radio wears the ring too').toEqual(RING_LIGHT);
  await page.keyboard.press('ArrowUp'); // 2 -> 1
  expect(await activeStar()).toBe('1');
  await page.keyboard.press('ArrowUp'); // 1 -> 5 (Chromium wraps)
  expect(await activeStar()).toBe('5');
  // The checked radio now shows server-side too (the glyph fill ladder):
  // draft state is pure local UI — NO POST has happened yet.
  await page.keyboard.press('ArrowDown'); // 5 -> 1 (wrapped)
  expect(await activeStar()).toBe('1');

  // ---- Walk B: one star picked => Submit is enabled and the ONLY
  // addition to the ladder, right between the textarea and orderMore.
  const stopsB = (await tabStopsCycle(page)).filter((s) => s !== 'body');
  const m = stopsB.indexOf('textarea#review-comment');
  expect(
    stopsB.slice(m),
    `enabled Submit inserted exactly one stop: ${stopsB.join(' > ')}`,
  ).toEqual([
    'textarea#review-comment',
    'testid:rate-submit',
    'a',
    'testid:order-again-FO-SEED10',
  ]);

  // Rings on the rungs the star picker exposes.
  await expectRing(page, '#review-comment', RING_LIGHT);
  await expectRing(page, 'main [data-testid="rate-submit"]', RING_LIGHT);
  await expectRing(page, 'main [data-testid="order-again-FO-SEED10"]', RING_LIGHT);

  // Read-only proof: Submit was never pressed, no review was posted, and
  // the page is still the same receipt.
  expect(page.url()).toContain(`/orders/${order.id}`);
  await expect(page.getByTestId('payment-panel')).toBeVisible();
});
