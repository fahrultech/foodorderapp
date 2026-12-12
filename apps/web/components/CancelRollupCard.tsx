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
 * - Static content: zero buttons, zero inputs — the card never moves the
 *   page's focus-stop inventory.
 */
export default function CancelRollupCard({ rollup }: { rollup: CancelReasonRollup }) {
  const t = useTranslations('Portal');
  const tc = useTranslations('CancelReason');
  return (
    <section
      className="mt-6 rounded-2xl border border-stone-200 bg-white p-5"
      aria-label={t('cancelRollupTitle')}
      data-testid="cancel-rollup-card"
    >
      <h2 className="text-lg font-bold">{t('cancelRollupTitle')}</h2>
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
