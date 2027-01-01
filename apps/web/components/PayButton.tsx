'use client';

import { useCallback, useState } from 'react';
import { api, ApiError, formatPrice } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTranslations } from 'next-intl';

/**
 * Pay button for a payable order (Phase 5 "web pay button").
 * One click = intent (POST /payments) + capture (POST /payments/:id/capture),
 * with either the session bearer or (Phase 15 #3) the guest magic-link token.
 * The mock gateway settles capture synchronously; a real provider adapter
 * drops in behind the same two endpoints without changing this component.
 *
 * Server rules the UI defers to (never re-implemented client-side):
 * amounts are order snapshots; a pending attempt is REPLAYED by POST
 * /payments (idempotent — no second intent, no double-charge); a failed row
 * is terminal and the next click starts a NEW attempt (that is exactly what
 * "Retry" does here); `ORDER_ALREADY_PAID` (409) means someone else settled
 * it — the parent refreshes history and the paid receipt replaces the
 * button.
 */
export default function PayButton({
  orderId,
  totalCents,
  onPaid,
  onUnavailable,
  receiptToken,
}: {
  orderId: string;
  totalCents: number;
  /** A succeeded capture landed — parent should refresh the order's payment history. */
  onPaid: () => void;
  /** Server says the order can never be paid from here (409 not-payable/cancelled): refresh or hide. */
  onUnavailable?: () => void;
  /** Magic-link rung (Phase 15 #3): pays a GUEST order bearer-free from the emailed receipt. */
  receiptToken?: string;
}) {
  const { getAccessToken } = useAuth();
  const t = useTranslations('Order');
  const [stage, setStage] = useState<'idle' | 'intent' | 'capture'>('idle');
  const [error, setError] = useState<string | null>(null);

  const pay = useCallback(async () => {
    // Session 191 (Phase 24 #4 slice 2): the button is aria-disabled while
    // busy, so this IN-HANDLER guard is what refuses a mid-flight re-press —
    // the click/Enter now reaches the handler instead of dying on the
    // native attribute that used to steal the keyboard place.
    if (stage !== 'idle') return;
    setError(null);
    const token = await getAccessToken();
    // Bearer rung when there is a session; the magic-link rung (guest with
    // an emailed `rt`) rides the capability instead — the API ladder picks
    // the same precedence, the client just never sends NEITHER.
    if (!token && !receiptToken) {
      setError(t('sessionExpired'));
      return;
    }
    const rt = token ? undefined : receiptToken;
    try {
      setStage('intent');
      const intent = await api.createPayment(token, orderId, rt);
      setStage('capture');
      if (intent.status === 'succeeded') {
        // Replay race: the attempt settled server-side already.
        onPaid();
        return;
      }
      const captured = await api.capturePayment(token, intent.id, rt);
      if (captured.status === 'succeeded') {
        onPaid();
        return;
      }
      // pending (provider not settled — cannot happen with the mock) or a
      // status we don't render as paid: show the truth, keep retry available.
      setStage('idle');
      setError(
        captured.failureReason ?? t('notSettled'),
      );
    } catch (err) {
      setStage('idle');
      if (err instanceof ApiError) {
        if (err.status === 409 && err.code === 'ORDER_ALREADY_PAID') {
          onPaid();
          return;
        }
        if (
          err.status === 409 &&
          (err.code === 'ORDER_NOT_PAYABLE' || err.code === 'ORDER_CANCELLED')
        ) {
          setError(err.message);
          onUnavailable?.();
          return;
        }
        if (err.status === 429) {
          setError(t('rateLimited'));
          return;
        }
        if (err.status === 502) {
          setError(t('gatewayRefused'));
          return;
        }
        if (err.status === 404) {
          setError(t('cannotPay'));
          return;
        }
        setError(err.message);
      } else {
        setError(t('apiUnreachable'));
      }
    }
  }, [getAccessToken, onPaid, onUnavailable, orderId, receiptToken, stage, t]);

  return (
    <div className="mt-3" data-testid="pay-button-wrap">
      {/* Session 191 (Phase 24 #4 slice 2): aria-disabled mirrors the
          in-handler stage guard; aria-busy is the mid-flight anchor (the
          label swaps to the stage copy, so text anchoring is banned). */}
      <button
        onClick={pay}
        aria-disabled={stage !== 'idle' || undefined}
        aria-busy={stage !== 'idle' || undefined}
        data-testid="pay-button"
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
      >
        {stage === 'intent'
          ? t('stageIntent')
          : stage === 'capture'
            ? t('stageCapture')
            : t('payCta', { price: formatPrice(totalCents) })}
      </button>
      {error && (
        <p
          role="alert"
          data-testid="pay-error"
          className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
        >
          {error}
        </p>
      )}
    </div>
  );
}
