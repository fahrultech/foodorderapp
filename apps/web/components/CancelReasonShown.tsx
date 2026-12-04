'use client';

import { useTranslations } from 'next-intl';
import { CANCEL_REASON_LABEL_KEYS } from '@/lib/api';

/**
 * One line rendering the cancel reason recorded on a CANCELLED order
 * (roadmap Phase 21 #3, session 172). Session 165 stored the code + note,
 * session 166 shipped the composer that SENDS them — this is where the
 * CUSTOMER finally reads them: receipt hero, history card (and the same
 * words ride the cancelled-status email server-side via email-copy.ts).
 *
 * Contract:
 *  - Renders NOTHING when no code exists — a bare cancel stays honest and
 *    the DOM keeps zero ghost lines (the e2e count-0 pin).
 *  - The label is the pick-list vocabulary (session 166's `reason*` keys),
 *    so the words read identically in the composer, on the card and in the
 *    email; an unknown future token falls back to its RAW value (data
 *    honesty — never a silent drop of a real classification).
 *  - Free text is optional and rides the same line after an em-dash; the
 *    API already trimmed blanks to NULL and stripped illegal codepoints,
 *    so it is display-safe as stored.
 *  - `shownLabel` deliberately contains no substring of any spec-pinned
 *    string (session-159 rule): notably NOT "cancelled"/"dibatalkan", so
 *    card-scoped getByText('Cancelled') pins stay single-match.
 */
export default function CancelReasonShown({
  code,
  text,
  className,
}: {
  code?: string | null;
  text?: string | null;
  className?: string;
}) {
  const t = useTranslations('CancelReason');
  if (!code) return null;
  const key = (CANCEL_REASON_LABEL_KEYS as Record<string, string | undefined>)[code];
  const label = key ? t(key) : code;
  return (
    <p data-testid="cancel-reason-shown" className={className}>
      {t('shownLabel')}: {label}
      {text ? ` — ${text}` : ''}
    </p>
  );
}
