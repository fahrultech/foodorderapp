'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import type { AppLocale } from '@/i18n/request';

export default function LocaleSwitcher({
  changeLocaleAction,
}: {
  changeLocaleAction: (locale: AppLocale) => Promise<void>;
}) {
  const locale = useLocale();
  const t = useTranslations('LocaleSwitcher');
  const [pending, startTransition] = useTransition();

  return (
    <div
      aria-label={t('label')}
      className="flex items-center rounded-full border border-stone-200 bg-stone-50 p-0.5 text-xs font-bold"
    >
      {(
        [
          ['en', 'EN', t('english')],
          ['id', 'ID', t('indonesian')],
        ] as const
      ).map(([value, shortLabel, accessibleLabel]) => (
        <button
          key={value}
          type="button"
          aria-label={accessibleLabel}
          aria-pressed={locale === value}
          /* Session 192 (Phase 24 #4 slice 3): the WHOLE expression rides
             aria here, and this is the honest deviation from the "validity
             half stays native" rule: the validity half (current locale)
             FLIPS UNDER THE USER'S OWN FOCUS at completion — a native
             disabled on the pressed button drops the caret to body, the
             exact session-184 class, and no tab-order contract is pinned
             at this site (unlike the promo Apply, session 180). aria-pressed
             already names the current rung; the guard below is the refusal.
             The old `disabled:` classes stay in the class string so the
             compiled CSS is untouched. */
          aria-disabled={pending || locale === value || undefined}
          aria-busy={pending || undefined}
          data-testid={`locale-switch-${value}`}
          onClick={() => {
            if (pending || locale === value) return;
            startTransition(() => void changeLocaleAction(value));
          }}
          // Session 262 (Phase 40 #1): fixed 44x44 boxes (was ~27x24 at 360).
          // h-11/w-11/justify-center are already-compiled tokens; the old
          // px-2 py-1 padding cannot reach 44 with two-letter labels.
          className={`flex h-11 w-11 items-center justify-center rounded-full transition disabled:cursor-default aria-disabled:cursor-wait ${
            locale === value
              ? 'bg-white text-brand-700 shadow-sm'
              : 'text-stone-500 hover:text-stone-900 disabled:opacity-60 aria-disabled:opacity-50'
          }`}
        >
          {shortLabel}
        </button>
      ))}
    </div>
  );
}
