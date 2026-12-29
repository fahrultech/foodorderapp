'use client';

import { useTranslations } from 'next-intl';

/**
 * Client-side twin of `components/ApiOffline.tsx` (the storefront's
 * server-rendered offline card) for the authenticated portal surfaces —
 * kitchen display, driver inbox (session 91 states audit).
 *
 * Same doctrine, same `api-offline` testid: a network drop or a 5xx says
 * nothing about the DATA, so the page must NOT fall through to its empty
 * state ("No orders", "No deliveries") — it says "we couldn't reach the
 * servers" instead (EN/ID via `PortalStates`) and offers an in-page retry
 * (re-fetch, not a full reload — the auth context stays warm).
 */
/**
 * `compact` (session 250): the SAME testids, roles and localized copy at
 * card-within-a-card sizing, for islands mounted INSIDE another card
 * (the OrderAgain button on history cards / receipt) where the full
 * max-w-lg p-10 banner would read as a page-level failure. Only already
 * compiled app-wide utilities are used — a new Tailwind combo would grow
 * the shared CSS chunk (session-184 uniform class).
 */
export function PortalOffline({
  onRetry,
  compact,
}: {
  onRetry: () => void;
  compact?: boolean;
}) {
  const t = useTranslations('PortalStates');
  return (
    <div
      data-testid="api-offline"
      role="alert"
      className={
        compact
          ? 'rounded-xl border border-amber-200 bg-amber-50 p-4 text-center'
          : 'mx-auto mt-6 max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-10 text-center'
      }
    >
      <p className={compact ? 'text-lg' : 'text-2xl'} aria-hidden>
        📡
      </p>
      <h2 className={compact ? 'mt-1 text-base font-bold text-amber-900' : 'mt-2 text-lg font-bold text-amber-900'}>
        {t('offlineTitle')}
      </h2>
      <p className={compact ? 'mt-1 text-xs text-amber-800' : 'mt-1 text-sm text-amber-800'}>{t('offlineBody')}</p>
      <button
        type="button"
        onClick={onRetry}
        className={
          compact
            ? 'mt-3 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700'
            : 'mt-6 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700'
        }
      >
        {t('retry')}
      </button>
    </div>
  );
}

/**
 * A FAILURE THAT ISN'T DOWNNESS (4xx, rejected token etc.): same lie
 * ban as PortalOffline — the empty state never renders over a failed
 * load — but the honest message here is the API's own error, plus retry.
 */
export function PortalLoadFailed({
  message,
  onRetry,
  compact,
}: {
  message: string;
  onRetry: () => void;
  compact?: boolean;
}) {
  const t = useTranslations('PortalStates');
  return (
    <div
      data-testid="portal-load-failed"
      role="alert"
      className={
        compact
          ? 'rounded-xl border border-rose-200 bg-rose-50 p-4 text-center'
          : 'mx-auto mt-6 max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-10 text-center'
      }
    >
      <p className={compact ? 'text-lg' : 'text-2xl'} aria-hidden>
        ⚠️
      </p>
      <h2 className={compact ? 'mt-1 text-base font-bold text-rose-900' : 'mt-2 text-lg font-bold text-rose-900'}>
        {t('loadFailedTitle')}
      </h2>
      <p className={compact ? 'mt-1 text-xs text-rose-700' : 'mt-1 text-sm text-rose-700'}>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={
          compact
            ? 'mt-3 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800'
            : 'mt-6 rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-800'
        }
      >
        {t('retry')}
      </button>
    </div>
  );
}
