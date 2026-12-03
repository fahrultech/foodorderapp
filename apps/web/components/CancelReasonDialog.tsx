'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  CANCEL_REASON_CODES,
  type CancelReason,
  type CancelReasonCode,
} from '@/lib/api';

/** The API's CancelReasonDto @MaxLength(255) mirrored in the UI. */
const REASON_TEXT_MAX = 255;

/** Enum token -> catalog key (labels live in the CancelReason namespace). */
const REASON_LABEL_KEYS: Record<CancelReasonCode, string> = {
  customer_request: 'reasonCustomerRequest',
  out_of_stock: 'reasonOutOfStock',
  restaurant_closed: 'reasonRestaurantClosed',
  payment_failed: 'reasonPaymentFailed',
  delivery_issue: 'reasonDeliveryIssue',
  suspected_fraud: 'reasonSuspectedFraud',
  stale_timeout: 'reasonStaleTimeout',
  other: 'reasonOther',
};

interface Props {
  /** Order code shown in the heading so the reason is never bound to the
   *  wrong card when two cancels are clicked in a row. */
  orderCode: string;
  /** An in-flight cancel: both actions lock, never a double submit. */
  busy?: boolean;
  onDismiss: () => void;
  onConfirm: (reason: CancelReason) => void;
}

/**
 * Cancel-reason composer (roadmap Phase 20, session 165's Web half). The API
 * has accepted `{reasonCode?, reasonText?}` on EVERY path into `cancelled`
 * since session 165; this is the surface that finally sends it, shared by the
 * owner dashboard card and the customer history card.
 *
 * Contract:
 *  - The reason stays OPTIONAL end to end: the pick list defaults to "no
 *    reason recorded" and the confirm then sends an EMPTY object, which the
 *    parents drop — the exact pre-feature bare-cancel wire and its NULL/NULL
 *    semantics survive untouched.
 *  - Free text is trimmed by the API (blank -> NULL, never an empty-string
 *    ghost); we mirror that and omit an all-whitespace note client-side too.
 *  - `stale_timeout` rides the list like every other code: a human cancelling
 *    a long-pending order may truthfully record it BEFORE the sweep stamps
 *    it; both paths converge on the same value by construction.
 *  - The parent mounts the component only while open (fresh state per order,
 *    no stale draft leaking between cards) and owns the network call.
 *
 * A11y follows the CartSwitchModal idiom: role=dialog + aria-modal, title via
 * aria-labelledby, Escape closes, initial focus lands on the pick list, and
 * every control carries a wired label (session-111 ring contract rides the
 * global :focus-visible outline).
 */
export default function CancelReasonDialog({
  orderCode,
  busy = false,
  onDismiss,
  onConfirm,
}: Props) {
  const t = useTranslations('CancelReason');
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    selectRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onDismiss();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  function submit() {
    if (busy) return;
    const trimmed = text.trim();
    onConfirm({
      ...(code ? { reasonCode: code as CancelReasonCode } : {}),
      ...(trimmed ? { reasonText: trimmed } : {}),
    });
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-stone-900/50 p-4 sm:items-center"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-reason-title"
        data-testid="cancel-reason-dialog"
        className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="cancel-reason-title" className="text-lg font-extrabold">
          {t('title', { code: orderCode })}
        </h2>

        <label
          htmlFor="cancel-reason-code"
          className="mt-4 block text-xs font-bold uppercase tracking-wide text-stone-500"
        >
          {t('codeLabel')}
        </label>
        <select
          id="cancel-reason-code"
          data-testid="cancel-reason-code"
          ref={selectRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">{t('codeNone')}</option>
          {CANCEL_REASON_CODES.map((c) => (
            <option key={c} value={c}>
              {t(REASON_LABEL_KEYS[c])}
            </option>
          ))}
        </select>

        <label
          htmlFor="cancel-reason-text"
          className="mt-4 block text-xs font-bold uppercase tracking-wide text-stone-500"
        >
          {t('textLabel')}
        </label>
        <textarea
          id="cancel-reason-text"
          data-testid="cancel-reason-text"
          rows={2}
          maxLength={REASON_TEXT_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('textPlaceholder')}
          className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        />

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-testid="cancel-reason-dismiss"
            onClick={onDismiss}
            disabled={busy}
            className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            {t('dismiss')}
          </button>
          <button
            type="button"
            data-testid="cancel-reason-confirm"
            onClick={submit}
            disabled={busy}
            className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {t('confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
