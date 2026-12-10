'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth';
import { ApiError, api, type DeliveryAddress, type DeliveryAddressInput } from '@/lib/api';
import { fallbackMessage } from '@/lib/locale-strings';

/** Mirrors the API's DTO bounds — fast client feedback, server stays the authority. */
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
// Session 160: the form edits the optional WGS84 pin as STRINGS (an input
// is text until parsed); submit converts to the numeric pair the DTO takes.
type AddressForm = Omit<DeliveryAddressInput, 'latitude' | 'longitude'> & {
  latitude: string;
  longitude: string;
};
const emptyForm: AddressForm = {
  label: '',
  recipientName: '',
  phone: '',
  address: '',
  isDefault: false,
  latitude: '',
  longitude: '',
};

/** Messages arrive from the `Addresses` namespace: module scope cannot call
 *  hooks (session 93 doctrine) — the component passes the translated set in. */
function validate(f: AddressForm, m: Record<string, string>): string | null {
  if (!f.label.trim()) return m.errLabelRequired;
  if (f.label.trim().length > 40) return m.errLabelTooLong;
  if (!f.recipientName.trim()) return m.errRecipientRequired;
  if (f.recipientName.trim().length > 120) return m.errRecipientTooLong;
  if (!PHONE_RE.test(f.phone.trim())) return m.errPhoneInvalid;
  if (!f.address.trim()) return m.errStreetRequired;
  if (f.address.trim().length > 500) return m.errStreetTooLong;
  // Partner rule mirrored client-side (the service guard stays the
  // authority): both-or-neither, real numbers inside the migration bounds.
  const lat = f.latitude.trim();
  const lng = f.longitude.trim();
  if ((lat === '') !== (lng === '')) return m.errCoordsPair;
  if (lat !== '') {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return m.errCoordsInvalid;
    if (la < -90 || la > 90 || ln < -180 || ln > 180) return m.errCoordsInvalid;
  }
  return null;
}

export default function AddressesPage() {
  const { status, getAccessToken } = useAuth();
  const t = useTranslations('Addresses');
  const h = useTranslations('Header');
  const c = useTranslations('Common');
  const ck = useTranslations('Checkout');
  const [rows, setRows] = useState<DeliveryAddress[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 'new' = add form open; a row id = that row in edit mode; null = read-only list.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<AddressForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const tok = await getAccessToken();
    if (!tok) return;
    try {
      const res = await api.listMyAddresses(tok);
      setRows(res.items);
      setLoadError(null);
    } catch (err) {
      // Phase 6 error-vs-empty doctrine (isApiDown twin of authedCall,
      // session 91): a network drop is NOT a generic "could not load" —
      // name the unreachable API, exactly like the favorites card does.
      setLoadError(err instanceof ApiError ? err.message : fallbackMessage('apiDown'));
    } finally {
      setLoaded(true);
    }
  }, [getAccessToken]);

  useEffect(() => {
    if (status === 'signedIn') void refresh();
  }, [status, refresh]);

  function openAdd() {
    setEditing('new');
    setForm(emptyForm);
    setFormError(null);
  }

  function openEdit(row: DeliveryAddress) {
    setEditing(row.id);
    setForm({
      label: row.label,
      recipientName: row.recipientName,
      phone: row.phone,
      address: row.address,
      isDefault: false,
      latitude: row.latitude == null ? '' : String(row.latitude),
      longitude: row.longitude == null ? '' : String(row.longitude),
    });
    setFormError(null);
  }

  async function submitForm() {
    if (!editing) return;
    // Session 190 (Phase 24 #4 slice): the form's Save buttons are now
    // aria-disabled (NOT native disabled) while a save is in flight, so this
    // guard IS the refusal — same busy-window no-op rung as act() below.
    if (saving) return;
    const problem = validate(form, {
      errLabelRequired: t('errLabelRequired'),
      errLabelTooLong: t('errLabelTooLong'),
      errRecipientRequired: t('errRecipientRequired'),
      errRecipientTooLong: t('errRecipientTooLong'),
      errPhoneInvalid: t('errPhoneInvalid'),
      errStreetRequired: t('errStreetRequired'),
      errStreetTooLong: t('errStreetTooLong'),
      errCoordsPair: t('errCoordsPair'),
      errCoordsInvalid: t('errCoordsInvalid'),
    });
    if (problem) {
      setFormError(problem);
      return;
    }
    const tok = await getAccessToken();
    if (!tok) return;
    setSaving(true);
    setFormError(null);
    const lat = form.latitude.trim();
    const coords: Pick<DeliveryAddressInput, 'latitude' | 'longitude'> =
      lat === ''
        ? // Edit mode sends an explicit null pair (clears the stored pin);
          // create just omits it. Both keys always move TOGETHER.
          editing === 'new'
          ? {}
          : { latitude: null, longitude: null }
        : { latitude: Number(lat), longitude: Number(form.longitude.trim()) };
    const trimmed: DeliveryAddressInput = {
      label: form.label.trim(),
      recipientName: form.recipientName.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      ...coords,
    };
    try {
      if (editing === 'new') {
        await api.createAddress(tok, { ...trimmed, isDefault: form.isDefault === true });
      } else {
        await api.updateAddress(tok, editing, trimmed);
      }
      setEditing(null);
      await refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : t('saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function act(id: string, fn: (tok: string) => Promise<unknown>) {
    // Session 189 (Phase 24 #3): the in-handler busy guard REPLACES the old
    // native-disabled block — the row buttons are aria-disabled now, so a
    // mid-flight activation reaches here and is silently refused (focus
    // stays put; the dashboard-row idiom, session 184).
    if (busyId) return;
    const tok = await getAccessToken();
    if (!tok) return;
    setBusyId(id);
    try {
      await fn(tok);
      await refresh();
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : fallbackMessage('apiDown'));
    } finally {
      setBusyId(null);
    }
  }

  const pending = status === 'loading' || (status === 'signedIn' && !loaded);

  return (
    <section>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        {status === 'signedIn' && rows.length > 0 && editing === null && (
          <button
            onClick={openAdd}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t('addAddress')}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-stone-500">{t('hint')}</p>

      {status === 'guest' && (
        <div className="mt-8 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-10 text-center">
          <p className="text-lg font-semibold text-stone-700">{t('gateTitle')}</p>
          <p className="mt-1 text-sm text-stone-500">{t('gateBody')}</p>
          <Link
            href="/login?next=%2Faddresses"
            className="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {h('signIn')}
          </Link>
        </div>
      )}

      {/* Loading-states pass (roadmap Phase 9): animated-pulse idiom + stable
          testids, mirroring the favorites page. */}
      {pending && (
        <ul
          className="mt-8 space-y-3"
          data-testid="addresses-skeleton"
          aria-busy="true"
          aria-label={t('loadingAria')}
        >
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-28 animate-pulse rounded-2xl bg-stone-100" aria-hidden />
          ))}
        </ul>
      )}

      {loadError && (
        <div
          role="alert"
          data-testid="addresses-error"
          className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
        >
          {loadError}
          <button
            onClick={() => void refresh()}
            className="ml-3 rounded-lg bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800"
          >
            {c('retry')}
          </button>
        </div>
      )}

      {/* A failed load is NOT an empty book: the empty card waits for a
          successful load (same error-vs-empty split as favorites / the
          session-91 portal doctrine — otherwise a dead API renders
          "No saved addresses yet" over missing data). */}
      {status === 'signedIn' && !pending && !loadError && rows.length === 0 && editing !== 'new' && (
        <div className="mt-8 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-10 text-center">
          <p className="text-lg font-semibold text-stone-700">{t('emptyTitle')}</p>
          <p className="mt-1 text-sm text-stone-500">{t('emptyBody')}</p>
          <button
            onClick={openAdd}
            className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t('addFirst')}
          </button>
        </div>
      )}

      {status === 'signedIn' && !pending && rows.length > 0 && (
        <ul className="mt-8 space-y-3">
          {rows.map((row) =>
            editing === row.id ? (
              <li key={row.id} className="rounded-2xl border border-brand-200 bg-white p-5">
                <h2 className="font-bold">{t('editHeading', { label: row.label })}</h2>
                <AddressFields form={form} setForm={setForm} isEdit />
                {formError && (
                  <p role="alert" className="mt-2 text-sm font-medium text-red-600">{formError}</p>
                )}
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={submitForm}
                    // Session 190 (Phase 24 #4 slice): aria-disabled, NOT
                    // disabled — same recipe as the row rungs above (guard in
                    // submitForm, busy anchor via aria-busy, already-compiled
                    // dimming combos only).
                    data-testid="address-form-save"
                    aria-disabled={saving || undefined}
                    aria-busy={saving || undefined}
                    className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
                  >
                    {saving ? t('saving') : t('saveChanges')}
                  </button>
                  <button
                    onClick={() => setEditing(null)}
                    className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-50"
                  >
                    {c('cancel')}
                  </button>
                </div>
              </li>
            ) : (
              <li
                key={row.id}
                data-testid={`address-row-${row.id}`}
                className="flex items-start justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5"
              >
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    {row.label}
                    {row.isDefault && (
                      <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">
                        {ck('defaultBadge')}
                      </span>
                    )}
                  </h2>
                  <p className="mt-1 text-sm text-stone-600">
                    {row.recipientName} · {row.phone}
                  </p>
                  <p className="mt-0.5 text-sm text-stone-500">
                    {row.address}
                    {row.latitude != null && row.longitude != null && (
                      <span
                        data-testid="address-pin-chip"
                        title={t('coordsHint')}
                        className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-700"
                      >
                        {t('pinChip')}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-start">
                  <button
                    onClick={() => openEdit(row)}
                    className="rounded-lg px-3 py-1.5 text-sm font-medium text-stone-600 hover:bg-stone-100"
                  >
                    {c('edit')}
                  </button>
                  {!row.isDefault && (
                    <button
                      onClick={() => act(row.id, (tok) => api.setDefaultAddress(tok, row.id))}
                      // Session 189 (Phase 24 #3): aria-disabled, NOT disabled
                      // (busy guard added in act(), see above). opacity-50 +
                      // cursor-wait are the ALREADY-COMPILED combos from the
                      // session-184 surfaces — no new utility rules, so the
                      // shared CSS chunk stays byte-still (uniform-class rule).
                      aria-disabled={busyId !== null || undefined}
                      aria-busy={busyId === row.id}
                      className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand-600 hover:bg-brand-50 aria-disabled:cursor-wait aria-disabled:opacity-50"
                    >
                      {t('makeDefault')}
                    </button>
                  )}
                  <button
                    onClick={() => act(row.id, (tok) => api.deleteAddress(tok, row.id))}
                    aria-disabled={busyId !== null || undefined}
                    aria-busy={busyId === row.id}
                    className="rounded-lg px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 aria-disabled:cursor-wait aria-disabled:opacity-50"
                  >
                    {c('delete')}
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      {status === 'signedIn' && editing === 'new' && (
        <div className="mt-6 rounded-2xl border border-brand-200 bg-white p-5">
          <h2 className="font-bold">{t('newHeading')}</h2>
          <AddressFields form={form} setForm={setForm} isEdit={false} />
          {formError && (
            <p role="alert" className="mt-2 text-sm font-medium text-red-600">{formError}</p>
          )}
          <div className="mt-4 flex gap-2">
            <button
              onClick={submitForm}
              // Session 190: same aria-disabled rung as the edit-form Save.
              data-testid="address-form-save"
              aria-disabled={saving || undefined}
              aria-busy={saving || undefined}
              className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
            >
              {saving ? t('saving') : t('saveAddress')}
            </button>
            <button
              onClick={() => setEditing(null)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-50"
            >
              {c('cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Shared add/edit form body. `isEdit` hides the create-only default checkbox.
 *  a11y pass #2 (session 81): every <label> ASSOCIATES with its control via
 *  htmlFor/id (they were orphans before — visually adjacent, programmatically
 *  unnamed), and the label input takes focus when the form opens. Only ONE
 *  instance of this form is ever mounted (editing is either 'new' or one row
 *  id), so the fixed ids cannot collide. */
function AddressFields({
  form,
  setForm,
  isEdit,
}: {
  form: AddressForm;
  setForm: (f: AddressForm) => void;
  isEdit: boolean;
}) {
  const t = useTranslations('Addresses');
  const c = useTranslations('Common');
  const ck = useTranslations('Checkout');
  const field =
    'w-full rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
  return (
    <div className="mt-3 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="address-label" className="mb-1 block text-sm font-medium">
            {t('labelField')}
          </label>
          <input
            id="address-label"
            autoFocus
            className={field}
            value={form.label}
            maxLength={40}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
            placeholder={t('labelPlaceholder')}
          />
        </div>
        <div>
          <label htmlFor="address-recipient" className="mb-1 block text-sm font-medium">
            {t('recipientLabel')}
          </label>
          <input
            id="address-recipient"
            className={field}
            value={form.recipientName}
            maxLength={120}
            onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
            placeholder={t('recipientPlaceholder')}
          />
        </div>
      </div>
      <div>
        <label htmlFor="address-phone" className="mb-1 block text-sm font-medium">
          {t('phoneFieldLabel')}
        </label>
        <input
          id="address-phone"
          className={field}
          value={form.phone}
          maxLength={32}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          placeholder={c('phonePlaceholder')}
        />
      </div>
      <div>
        <label htmlFor="address-street" className="mb-1 block text-sm font-medium">
          {t('streetLabel')}
        </label>
        <textarea
          id="address-street"
          rows={3}
          className={field}
          value={form.address}
          maxLength={500}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
          placeholder={ck('addressPlaceholder')}
        />
      </div>
      {/* Optional drop-off pin (session 160). One field per WGS84 axis,
          decimal text (inputMode keeps tablet keyboards usable); the pair
          rule is validated above and re-checked by the service guard. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="address-latitude" className="mb-1 block text-sm font-medium">
            {t('latitudeLabel')}
          </label>
          <input
            id="address-latitude"
            className={field}
            value={form.latitude}
            inputMode="decimal"
            maxLength={12}
            onChange={(e) => setForm({ ...form, latitude: e.target.value })}
            placeholder="-6.2088"
          />
        </div>
        <div>
          <label htmlFor="address-longitude" className="mb-1 block text-sm font-medium">
            {t('longitudeLabel')}
          </label>
          <input
            id="address-longitude"
            className={field}
            value={form.longitude}
            inputMode="decimal"
            maxLength={13}
            onChange={(e) => setForm({ ...form, longitude: e.target.value })}
            placeholder="106.8456"
          />
        </div>
      </div>
      <p className="text-xs text-stone-500">{t('coordsHint')}</p>
      {!isEdit && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.isDefault === true}
            onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
            className="h-4 w-4 rounded border-stone-300"
          />
          {t('setDefaultCheck')}
        </label>
      )}
    </div>
  );
}
