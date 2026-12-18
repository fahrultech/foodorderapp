'use client';

import { useTranslations } from 'next-intl';
import { CANCEL_REASON_LABEL_KEYS } from '@/lib/api';
import type { CancelReasonRollup } from '@/lib/api';

/** Viewer-locale instant rendering, same shape as the admin page's dates. */
function formatInstant(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Segmented windows offered by the picker (roadmap Phase 27 #1). All three
 * sit inside the server's closed 1..365 range and the DEFAULT matches the
 * server default (session 201), so the untouched initial read stays a
 * `windowDays: 30` payload — every pre-picker pin in the e2e suite holds.
 */
export const CANCEL_ROLLUP_WINDOWS = [7, 30, 90] as const;

/**
 * Compact cancel-reason rollup card (roadmap Phase 26 #1, web half) shared
 * by BOTH rungs: `/dashboard/analytics` consumes the owner route
 * (GET /restaurants/:id/orders/cancel-reasons) and `/admin` the platform
 * one (GET /admin/cancel-reasons). The API guarantees the shape
 * (session 200): one batched GROUP BY, rows ordered count DESC then code
 * ASC with the NULL bucket last among ties.
 *
 * Contracts mirrored here:
 * - The summary line renders the SERVER-resolved window + cancelledTotal;
 *   the rows below always sum to exactly that total — the NULL-code bucket
 *   gets its own visible row (`CancelReason.codeNone`), never merged.
 * - Code labels ride the ONE existing vocabulary (session 166 `reason*`
 *   keys shared with the composer and the receipt line), so a code reads
 *   identically everywhere; an unknown future token falls back to its RAW
 *   value (data honesty — never a silent drop).
 * - Success-only renderer: the OWNERSHIP of a loud degradation card on a
 *   failed read stays with each page (session-85 rule — a failure never
 *   dresses up as the honest-empty "no cancels" state, and the empty state
 *   only ever comes from a SUCCESSFUL fetch, session 91 doctrine).
 * - Static rollup content + ONE interactive affordance (Phase 27 #1): a
 *   7/30/90 segmented window picker above the summary. It is pure presentational
 *   wiring — the card owns NO fetch and NO state; the page owns the requested
 *   window and refetches. The pressed segment is derived from the
 *   SERVER-resolved `rollup.windowDays`, never from the local click, so the
 *   highlight is a live payload cross-check: it only moves once the response
 *   confirms the window actually applied (both pages unmount the card while a
 *   refetch is in flight, so an optimistic highlight is impossible by
 *   construction). The buttons reuse the session-186 orders/my date-range
 *   idiom (aria-pressed toggle group, not a tabs widget).
 */
export default function CancelRollupCard({
  rollup,
  onDaysChange,
}: {
  rollup: CancelReasonRollup;
  /** Called only when the user picks a window the server has not applied. */
  onDaysChange: (days: number) => void;
}) {
  const t = useTranslations('Portal');
  const tc = useTranslations('CancelReason');
  // Server truth, not click truth — see the header contract bullet. A window
  // outside the offered trio (server default drift, future knob) simply
  // leaves no segment pressed; the summary line still states it honestly.
  const activeDays = rollup.windowDays;
  return (
    <section
      className="mt-6 rounded-2xl border border-stone-200 bg-white p-5"
      aria-label={t('cancelRollupTitle')}
      data-testid="cancel-rollup-card"
    >
      <h2 className="text-lg font-bold">{t('cancelRollupTitle')}</h2>
      <div
        className="mt-3 flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('cancelRollupWindowAria')}
        data-testid="cancel-rollup-window-group"
      >
        {CANCEL_ROLLUP_WINDOWS.map((days) => (
          <button
            key={days}
            type="button"
            data-testid={`cancel-rollup-window-${days}`}
            aria-pressed={activeDays === days}
            onClick={() => {
              if (activeDays !== days) onDaysChange(days);
            }}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              activeDays === days
                ? 'bg-brand-600 text-white'
                : 'border border-stone-300 bg-white text-stone-500 hover:bg-stone-100'
            }`}
          >
            {t('cancelRollupWindowDays', { days })}
          </button>
        ))}
      </div>
      <p className="text-sm text-stone-500" data-testid="cancel-rollup-summary">
        {t('cancelRollupBody', { total: rollup.cancelledTotal, days: rollup.windowDays })}
      </p>
      {rollup.items.length === 0 ? (
        <p className="mt-4 text-sm text-stone-400" data-testid="cancel-rollup-empty">
          {t('cancelRollupEmpty')}
        </p>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-sm" aria-label={t('cancelRollupTitle')}>
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-400">
                <th scope="col" className="px-2 py-2">{tc('codeLabel')}</th>
                <th scope="col" className="px-2 py-2 text-right">{t('cancelRollupThCancels')}</th>
                <th scope="col" className="px-2 py-2">{t('cancelRollupThLast')}</th>
              </tr>
            </thead>
            <tbody>
              {rollup.items.map((item) => {
                const key = item.code
                  ? (CANCEL_REASON_LABEL_KEYS as Record<string, string | undefined>)[item.code]
                  : undefined;
                return (
                  <tr
                    key={item.code ?? '__no_reason__'}
                    className="border-b border-stone-100 last:border-0"
                    data-testid="cancel-rollup-row"
                  >
                    <th scope="row" className="px-2 py-2 text-left font-semibold text-stone-700">
                      {item.code === null
                        ? tc('codeNone')
                        : key
                          ? tc(key)
                          : item.code}
                    </th>
                    <td className="px-2 py-2 text-right font-bold tabular-nums" data-testid="cancel-rollup-count">
                      {item.count}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-stone-500">
                      {item.lastCancelledAt ? formatInstant(item.lastCancelledAt) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
