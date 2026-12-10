'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/lib/cart';
import { useAuth } from '@/lib/auth';
import { useIsCompactViewport } from '@/lib/use-compact-viewport';
import { api, formatPrice, optionRowLabels, DeliveryAddress, PromoPreview, Restaurant } from '@/lib/api';
import { useTranslations } from 'next-intl';

/** A validated promo from the soft-200 /promos/validate endpoint. */
type AppliedPromo = Extract<PromoPreview, { valid: true }>;

/**
 * Live pricing pulled from GET /restaurants/:id — the same source the server
 * prices the order from (integer cents). Until it resolves we know the fee is
 * real, so "Place order" stays disabled; if the fetch fails we allow submit
 * and let the server-side validation be the authority.
 */
type PricingState = 'loading' | 'ready' | 'unavailable';

export default function CheckoutPage() {
  const router = useRouter();
  const t = useTranslations('Checkout');
  const c = useTranslations('Common');
  const { status, user, getAccessToken } = useAuth();
  const { lines, subtotalCents, restaurantId, restaurantName, clear } = useCart();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Phone-width: a sticky bottom bar owns the live total + submit so the
  // primary action never sits below the whole form (session 83).
  const compact = useIsCompactViewport();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [pricing, setPricing] = useState<PricingState>('loading');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [form, setForm] = useState({
    customerName: '',
    contactPhone: '',
    contactEmail: '',
    deliveryAddress: '',
    note: '',
  });
  // Saved-address picker state (signed-in only). `selectedAddressId` is what
  // we send as deliveryAddressId — the SERVER then copies its own stored text
  // onto the order, so the visible fields are a convenience echo. Selecting a
  // row prefills them; editing any of them falls back to manual ("none").
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);

  useEffect(() => {
    if (status !== 'signedIn') return;
    let active = true;
    (async () => {
      const tok = await getAccessToken();
      if (!tok) return;
      try {
        const res = await api.listMyAddresses(tok);
        if (!active) return;
        setAddresses(res.items);
        // Pre-select the default row (API keeps exactly one while non-empty)
        // and prefill the form so the guest-style required fields also match.
        const def = res.items.find((a) => a.isDefault);
        if (def) {
          setSelectedAddressId(def.id);
          setForm((f) => ({
            ...f,
            customerName: def.recipientName,
            contactPhone: def.phone,
            deliveryAddress: def.address,
          }));
        }
      } catch {
        if (active) setAddresses([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [status, getAccessToken]);

  // Receipt-proof email: prefill the account address for signed-in
  // customers (editable either way). Guests MUST type one — it is the only
  // key that unlocks their receipt page later (API Phase 6).
  useEffect(() => {
    if (status !== 'signedIn' || !user?.email) return;
    setForm((f) => (f.contactEmail ? f : { ...f, contactEmail: user.email }));
  }, [status, user]);

  /** Any hand-edit of a contact field disclaims the saved-address selection. */
  function setContactField(key: 'customerName' | 'contactPhone' | 'deliveryAddress', value: string) {
    setSelectedAddressId(null);
    setForm((f) => ({ ...f, [key]: value }));
  }

  function chooseAddress(addr: DeliveryAddress) {
    setSelectedAddressId(addr.id);
    setForm((f) => ({
      ...f,
      customerName: addr.recipientName,
      contactPhone: addr.phone,
      deliveryAddress: addr.address,
    }));
  }

  useEffect(() => {
    if (!restaurantId) return;
    let active = true;
    setPricing('loading');
    api
      .getRestaurant(restaurantId)
      .then((r) => {
        if (!active) return;
        setRestaurant(r);
        setPricing('ready');
      })
      .catch(() => {
        if (active) setPricing('unavailable');
      });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  // A promo was previewed against ONE cart at ONE restaurant; if either moves,
  // the cached verdict is stale — drop it and let the customer re-apply.
  useEffect(() => {
    setAppliedPromo(null);
    setPromoError(null);
  }, [subtotalCents, restaurantId]);

  if (lines.length === 0 || !restaurantId) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <h1 className="text-xl font-bold">{t('emptyTitle')}</h1>
        <p className="mt-1 text-sm text-stone-500">{t('emptyBody')}</p>
      </div>
    );
  }

  const deliveryFeeCents = pricing === 'ready' && restaurant ? restaurant.deliveryFeeCents : null;
  const minOrderCents = pricing === 'ready' && restaurant ? restaurant.minOrderCents : null;
  // The server clamps discounts to the subtotal, so mirroring it here only ever
  // reproduces the same number — this display is a preview, never the authority.
  const discountCents = appliedPromo ? appliedPromo.discountCents : 0;
  const totalCents =
    deliveryFeeCents === null
      ? null
      : subtotalCents - discountCents + deliveryFeeCents;
  const belowMinimum = minOrderCents !== null && subtotalCents < minOrderCents;
  const missingCents = minOrderCents === null ? 0 : minOrderCents - subtotalCents;
  const pricingLoading = pricing === 'loading';
  // Gate submit on real pricing: loading blocks, unavailable (fetch failed)
  // falls through to server-side validation, below-minimum always blocks.
  // Session 192 split the expression itself: belowMinimum is the NATIVE
  // rung on both submit handles; pricingLoading/submitting ride
  // aria-disabled, and the submit() handler guard mirrors all three.

  async function applyPromo() {
    const code = promoInput.trim();
    // Session 192 (Phase 24 #4 slice 3): the empty-code half stays a
    // native-disabled rung (session-180 tab-order contract); the checking
    // window is the busy half, now aria-disabled — this guard is the
    // mid-flight refusal the native attribute used to provide.
    if (!code || !restaurantId || promoChecking) return;
    setPromoChecking(true);
    setPromoError(null);
    setAppliedPromo(null);
    try {
      const res = await api.validatePromo({ code, restaurantId, subtotalCents });
      if (res.valid) setAppliedPromo(res);
      else setPromoError(res.message);
    } catch {
      // Endpoint unreachable — the order itself will still server-check the
      // code on submit, but right now we can only offer the honest message.
      setPromoError(t('promoCheckError'));
    } finally {
      setPromoChecking(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // Session 192 (Phase 24 #4 slice 3): with the busy half (submitting /
    // pricingLoading) moved OFF the native `disabled` attribute, this guard
    // is the mid-flight refusal — it mirrors the ORIGINAL canSubmit exactly,
    // including
    // the belowMinimum validity rung so implicit-submit (Enter in a field)
    // can never place an order under the min.
    if (!restaurantId || lines.length === 0 || submitting || pricingLoading || belowMinimum)
      return;
    setSubmitting(true);
    setError(null);
    try {
      const order = await api.createOrder({
        restaurantId,
        // optionChoiceIds rides only when the line actually carries picks;
        // the server re-validates every id and re-prices the line itself.
        items: lines.map((l) => ({
          menuItemId: l.menuItemId,
          quantity: l.quantity,
          ...(l.options.length
            ? { optionChoiceIds: l.options.map((x) => x.choiceId) }
            : {}),
        })),
        customerName: form.customerName,
        contactPhone: form.contactPhone,
        deliveryAddress: form.deliveryAddress,
        // Receipt access proof — the order page reads it back as the guest
        // credential; the server lowercases/trims it before storing.
        contactEmail: form.contactEmail.trim() || undefined,
        note: form.note || undefined,
        // When a saved row is selected we send its id: the server ignores the
        // echoed fields above and copies its own stored text onto the order.
        ...(selectedAddressId ? { deliveryAddressId: selectedAddressId } : {}),
        // Only codes that PASSED the preview are sent; the server re-evaluates
        // it against its own subtotal either way — this is a claim, not trust.
        ...(appliedPromo ? { promoCode: appliedPromo.code } : {}),
      });
      clear();
      // ?pay=1: the order page elevates the payment card. Only meaningful for
      // signed-in customers — payment is JWT-gated server-side, so guests land
      // on the panel's "sign in to pay" hint instead of a dead button.
      const proof = form.contactEmail.trim()
        ? `&email=${encodeURIComponent(form.contactEmail.trim())}`
        : '';
      router.push(
        `/orders/${order.id}?code=${order.code}${proof}${status === 'signedIn' ? '&pay=1' : ''}`,
      );
    } catch (err: any) {
      setError(err.message || t('orderError'));
      setSubmitting(false);
    }
  }

  // text-base (16px) on purpose: iOS Safari auto-zooms the viewport when a
  // focused input is smaller, which breaks the sticky bar layout mid-form.
  const field =
    'w-full rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';

  return (
    <>
    <div className="mx-auto grid max-w-4xl gap-8 md:grid-cols-2">
      <div>
        <h1 className="text-2xl font-extrabold">{t('title')}</h1>
        <form id="checkout-form" onSubmit={submit} className="mt-6 space-y-4">
          {belowMinimum && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800"
            >
              {t('minAlert', {
                name: restaurantName ?? t('minThisRestaurant'),
                price: formatPrice(minOrderCents!),
                gap: formatPrice(missingCents),
              })}{' '}
              <a className="underline" href="/cart">
                {t('backToCart')}
              </a>
              .
            </div>
          )}
          {pricing === 'unavailable' && (
            <p className="rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">
              {t('pricingDown')}
            </p>
          )}
          {status === 'signedIn' && addresses.length > 0 && (
            <fieldset className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
              <legend className="px-1 text-sm font-semibold text-stone-700">
                {t('savedTitle')}
              </legend>
              <div className="space-y-2" data-testid="checkout-address-picker">
                {addresses.map((a) => (
                  <label
                    key={a.id}
                    className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-sm ${
                      selectedAddressId === a.id
                        ? 'border-brand-500 bg-white ring-2 ring-brand-100'
                        : 'border-stone-200 bg-white hover:border-stone-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="saved-address"
                      className="mt-1"
                      checked={selectedAddressId === a.id}
                      onChange={() => chooseAddress(a)}
                      data-testid={`checkout-address-${a.id}`}
                    />
                    <span className="min-w-0">
                      <span className="font-semibold">
                        {a.label}
                        {a.isDefault && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">
                            {t('defaultBadge')}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-stone-500">
                        {t('addrLine', { name: a.recipientName, address: a.address })}
                      </span>
                    </span>
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedAddressId(null)}
                  className={`inline-flex min-h-11 items-center rounded-lg px-1 text-xs font-medium underline ${
                    selectedAddressId === null ? 'text-brand-600' : 'text-stone-500'
                  }`}
                >
                  {t('manualCta')}
                </button>
              </div>
              <p className="mt-2 text-xs text-stone-500">
                {t('manageBook')}{' '}
                <Link href="/addresses" className="font-medium text-brand-600 hover:underline">
                  {t('editAddresses')}
                </Link>
              </p>
            </fieldset>
          )}
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="checkout-name">
              {t('nameLabel')}
            </label>
            <input
              id="checkout-name"
              required
              autoComplete="name"
              className={field}
              value={form.customerName}
              onChange={(e) => setContactField('customerName', e.target.value)}
              placeholder={t('namePlaceholder')}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="checkout-phone">
              {t('phoneLabel')}
            </label>
            <input
              id="checkout-phone"
              required
              autoComplete="tel"
              inputMode="tel"
              className={field}
              value={form.contactPhone}
              onChange={(e) => setContactField('contactPhone', e.target.value)}
              placeholder="+62 812 3456 7890"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="checkout-email">
              {t('emailLabel')}
            </label>
            <input
              id="checkout-email"
              required
              type="email"
              autoComplete="email"
              inputMode="email"
              className={field}
              value={form.contactEmail}
              onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
              placeholder="you@example.com"
              aria-describedby="checkout-email-help"
            />
            <p id="checkout-email-help" className="mt-1 text-xs text-stone-500">
              {t('emailHelp')}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="checkout-address">
              {t('addressLabel')}
            </label>
            <textarea
              id="checkout-address"
              required
              rows={3}
              autoComplete="street-address"
              className={field}
              value={form.deliveryAddress}
              onChange={(e) => setContactField('deliveryAddress', e.target.value)}
              placeholder={t('addressPlaceholder')}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="checkout-note">
              {t('noteLabel')}
            </label>
            <textarea
              id="checkout-note"
              rows={2}
              // Client mirror of the wire cap (CreateOrderDto
              // ORDER_NOTE_MAX_LENGTH, session 179) — keep both at 500.
              maxLength={500}
              className={field}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder={t('notePlaceholder')}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            /* Session 192 (Phase 24 #4 slice 3): condition-split of
               `!canSubmit`. belowMinimum (validity) stays native; the
               submitting/pricingLoading window rides aria-disabled +
               aria-busy. This is a type=submit inside the form, so the
               native attribute used to ALSO block implicit submission
               (Enter in a field) mid-flight — the submit() guard is the
               refusal now (session-191 insight, live here too). */
            disabled={belowMinimum || undefined}
            aria-disabled={submitting || pricingLoading || undefined}
            aria-busy={submitting || pricingLoading || undefined}
            data-testid="checkout-submit"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand-600 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:bg-stone-300 aria-disabled:cursor-wait aria-disabled:opacity-50"
          >
            {submitting
              ? t('placing')
              : pricingLoading
                ? t('loadingFee')
                : belowMinimum
                  ? t('belowMin')
                  : t('placeOrderPrice', { price: formatPrice(totalCents ?? subtotalCents) })}
          </button>
        </form>
      </div>

      <aside className="h-fit rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="font-bold">{t('summaryTitle')}</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {lines.map((l) => (
            <li key={l.lineKey} className="flex justify-between">
              <span>
                {c('qtyLine', { count: String(l.quantity), name: l.name })}
                {l.options.length > 0 && (
                  <span className="block text-xs text-stone-500">
                    {optionRowLabels(l.options).join(' · ')}
                  </span>
                )}
              </span>
              <span>{formatPrice(l.priceCents * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-stone-200 pt-3 text-sm">
          <div className="flex justify-between text-stone-500">
            <span>{c('subtotal')}</span>
            <span>{formatPrice(subtotalCents)}</span>
          </div>
          <div className="mt-1 flex justify-between text-stone-500">
            <span>{c('wordDelivery')}</span>
            <span data-testid="checkout-delivery">
              {pricingLoading
                ? t('feeLoading')
                : deliveryFeeCents === null
                  ? t('feeKitchen')
                  : deliveryFeeCents === 0
                    ? t('feeFree')
                    : formatPrice(deliveryFeeCents)}
            </span>
          </div>
          {/* Delivery ETA honesty (session 113): the observed row appears ONLY
              on a server-derived median; estimate/null add nothing today
              beyond the restaurant page's curated line. */}
          {restaurant?.deliveryEta?.source === 'observed' && (
            <div className="mt-1 flex justify-between text-stone-500" data-testid="checkout-eta">
              <span>{t('etaLabel')}</span>
              <span>
                {t('etaUsually', {
                  minutes: String(Math.max(1, Math.round(restaurant.deliveryEta.seconds / 60))),
                })}
              </span>
            </div>
          )}
          {minOrderCents !== null && (
            <div className="mt-1 flex justify-between text-stone-500">
              <span>{t('minOrderRow')}</span>
              <span>{formatPrice(minOrderCents)}</span>
            </div>
          )}
          {discountCents > 0 && (
            <div className="mt-1 flex justify-between font-medium text-emerald-600">
              <span data-testid="checkout-promo-label">{c('promoLine', { code: appliedPromo!.code })}</span>
              <span data-testid="checkout-promo">-{formatPrice(discountCents)}</span>
            </div>
          )}
          <div className="mt-3 space-y-1 border-t border-dashed border-stone-200 pt-3">
            <label
              htmlFor="checkout-promo-code"
              className="block text-xs font-medium uppercase tracking-wide text-stone-500"
            >
              {t('promoLabel')}
            </label>
            <div className="flex gap-2">
              <input
                id="checkout-promo-code"
                className="w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base uppercase outline-none focus:border-brand-500"
                value={promoInput}
                onChange={(e) => {
                  setPromoInput(e.target.value);
                  setAppliedPromo(null);
                  setPromoError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyPromo();
                  }
                }}
                placeholder={t('promoPlaceholder')}
                maxLength={24}
                data-testid="checkout-promo-input"
              />
              <button
                type="button"
                onClick={applyPromo}
                /* Session 192 (Phase 24 #4 slice 3): the EMPTY-input validity
                   half stays native so the session-180 tab-order pins keep
                   their exact meaning (no testid either — the focus walk
                   names this stop `button`); the promoChecking window rides
                   aria-disabled + aria-busy, refused by the applyPromo guard. */
                disabled={!promoInput.trim() || undefined}
                aria-disabled={promoChecking || undefined}
                aria-busy={promoChecking || undefined}
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-brand-600 px-3 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50 disabled:border-stone-300 disabled:text-stone-400 aria-disabled:cursor-wait aria-disabled:opacity-50"
              >
                {promoChecking ? t('checkingPromo') : appliedPromo ? t('applied') : t('apply')}
              </button>
            </div>
            {appliedPromo && (
              <p className="text-xs text-emerald-600">{appliedPromo.description}</p>
            )}
            {promoError && (
              <p role="alert" className="text-xs font-medium text-red-600" data-testid="checkout-promo-error">
                {promoError}
              </p>
            )}
          </div>
          <div className="mt-2 flex justify-between text-base font-extrabold">
            <span>{c('total')}</span>
            <span data-testid="checkout-total">
              {totalCents === null ? '—' : formatPrice(totalCents)}
            </span>
          </div>
        </div>
      </aside>
    </div>

    {compact && (
      <div
        data-testid="mobile-submit-bar"
        className="sticky bottom-0 z-10 -mx-4 mt-6 flex items-center gap-4 border-t border-stone-200 bg-white/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
      >
        <div className="min-w-0">
          <p className="text-xs text-stone-500">{c('total')}</p>
          <p className="text-lg font-extrabold leading-tight">
            {formatPrice(totalCents ?? subtotalCents)}
          </p>
        </div>
        {/* `form=` re-targets the ONE form above: same submit handler, same
            server-side validation — this bar is a second handle, not a
            second flow. Disabled state mirrors the in-form button. */}
        <button
          type="submit"
          form="checkout-form"
          disabled={belowMinimum || undefined}
          aria-disabled={submitting || pricingLoading || undefined}
          aria-busy={submitting || pricingLoading || undefined}
          data-testid="mobile-submit-cta"
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:bg-stone-300 aria-disabled:cursor-wait aria-disabled:opacity-50"
        >
          {submitting
            ? t('placing')
            : pricingLoading
              ? t('loadingFee')
              : belowMinimum
                ? t('belowMin')
                : t('placeOrder')}
        </button>
      </div>
    )}
    </>
  );
}
