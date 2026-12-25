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
