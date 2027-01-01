'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';

export type AppTheme = 'light' | 'dark';

export default function ThemeSwitcher({
  theme,
  changeThemeAction,
}: {
  theme: AppTheme;
  changeThemeAction: (theme: AppTheme) => Promise<void>;
}) {
  const t = useTranslations('ThemeSwitcher');
  const [pending, startTransition] = useTransition();
  const nextTheme: AppTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    // Session 191 (Phase 24 #4 slice 2): aria-disabled mirrors an in-handler
    // guard on the transition's pending window — a native disabled attribute
    // dumped the keyboard place the moment Enter fired (sessions 168/184/189/190
    // class). Only already-compiled aria-disabled: combos, no shared-CSS growth.
    <button
      type="button"
      aria-label={theme === 'dark' ? t('useLight') : t('useDark')}
      aria-pressed={theme === 'dark'}
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      data-testid="theme-toggle"
      onClick={() => {
        if (pending) return;
        startTransition(() => void changeThemeAction(nextTheme));
      }}
      // Session 262 (Phase 40 #1): 44x44 thumb zone — the header chrome audit
      // measured this icon button at 32x32 at 360x800. h-11/w-11 are the
      // already-compiled cart-stepper tokens (zero new utilities).
      className="flex h-11 w-11 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-base transition hover:border-brand-500 aria-disabled:cursor-wait aria-disabled:opacity-50"
    >
      <span aria-hidden>{theme === 'dark' ? '☀️' : '🌙'}</span>
    </button>
  );
}
