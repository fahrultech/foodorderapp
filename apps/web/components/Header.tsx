'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCart } from '@/lib/cart';
import { useAuth } from '@/lib/auth';
import { isNavGated, subscribeNavGate } from '@/lib/nav-gate';
import { usePushNotifications } from '@/lib/push-notifications';
import PushNotificationButton from '@/components/PushNotificationButton';
import LocaleSwitcher from '@/components/LocaleSwitcher';
import ThemeSwitcher, { type AppTheme } from '@/components/ThemeSwitcher';
import type { AppLocale } from '@/i18n/request';
import { useTranslations } from 'next-intl';

export default function Header({
  theme,
  changeLocaleAction,
  changeThemeAction,
}: {
  theme: AppTheme;
  changeLocaleAction: (locale: AppLocale) => Promise<void>;
  changeThemeAction: (theme: AppTheme) => Promise<void>;
}) {
  const t = useTranslations('Header');
  const { count } = useCart();
  const { status, user, logout } = useAuth();
  const { disconnectBeforeLogout } = usePushNotifications();
  const pathname = usePathname();
  const router = useRouter();
  // Post-auth-redirect settle gate (see lib/nav-gate.ts): while an auth
  // form's redirect is in flight the whole nav is inert, so no click can
  // start inside the drag window and get swallowed by the landing redirect.
  // Server snapshot false -> hydration-safe; the gate only ever engages on
  // client interaction.
  const navGated = useSyncExternalStore(subscribeNavGate, isNavGated, () => false);
  // Session 262 (Phase 40 #1): the shared header's thumb-zone pass at 360x800.
  // Every nav handle gets the session-256 idiom (`inline-flex min-h-11
  // items-center`) UNCONDITIONALLY — this is the root-layout uniform class the
  // three earlier passes deferred, measured by the session's BEFORE/AFTER
  // audits. All tokens are already compiled (zero new Tailwind utilities;
  // compiled-CSS order proof: `.hidden` follows `.inline-flex` in globals, so
  // the addresses/account responsive `hidden` legs keep their semantics).
  const navLink = 'inline-flex min-h-11 items-center';
  // The text links need BOTH axes: `Map` measured 44x27 after the height fix
  // (the session-261 `All`-tab lesson — WCAG 2.5.5 is an AREA floor).
  // px-3 is an already-compiled token; pills/buttons keep their own padding.
  const navLinkWide = `${navLink} px-3`;

  async function signOut() {
    await disconnectBeforeLogout();
    await logout();
    // Back to a neutral page: history/cart are guest-visible anyway.
    router.push('/');
  }

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur">
      {/* flex-wrap is the 360px horizontal-overflow fix for the shared
          chrome: guest nav is ~440px of content, so on phones it wraps to
          extra rows instead of pushing document scrollWidth past the
          viewport (asserted by the mobile cart/checkout e2e specs). */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-y-2 px-4 py-3">
        <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2 text-xl font-bold text-brand-600">
          <span aria-hidden>🍜</span> FoodOrder
        </Link>
        <nav
          className="flex flex-wrap items-center justify-end gap-x-2.5 gap-y-2 text-sm sm:gap-x-4"
          data-navgated={navGated ? '1' : '0'}
          inert={navGated}
          // pointer-events:none (not just `inert`) is the half that makes
          // Playwright's hit-target check WAIT instead of silently no-op'ing
          // a click into a redirect in flight — the regression spec pins it.
          style={navGated ? { pointerEvents: 'none' } : undefined}
        >
          <Link
            href="/"
            className={`${navLinkWide} ${pathname === '/' ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
          >
            {t('restaurants')}
          </Link>
          <Link
            href="/map"
            className={`${navLinkWide} ${pathname === '/map' ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
          >
            {t('map')}
          </Link>
          {/* 'loading' renders nothing on server AND first client paint -> hydration-safe. */}
          {status === 'loading' && <span className="h-11 w-20 rounded-full bg-stone-100" aria-hidden />}
          {status === 'guest' && (
            <>
              <Link
                href="/login"
                className={`${navLink} rounded-full px-3 py-2 font-semibold text-stone-700 hover:bg-stone-100 sm:px-4`}
              >
                {t('signIn')}
              </Link>
              <Link
                href="/register"
                className={`${navLink} rounded-full border border-brand-600 px-3 py-2 font-semibold text-brand-600 hover:bg-brand-50 sm:px-4`}
              >
                {t('register')}
              </Link>
            </>
          )}
          {status === 'signedIn' && user && (
            <>
              {user.role === 'admin' && (
                <Link
                  href="/admin"
                  className={`${navLinkWide} ${pathname.startsWith('/admin') ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
                >
                  {t('admin')}
                </Link>
              )}
              {(user.role === 'owner' || user.role === 'admin') && (
                <Link
                  href="/dashboard"
                  className={`${navLinkWide} ${pathname.startsWith('/dashboard') ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
                >
                  {t('dashboard')}
                </Link>
              )}
              {user.role === 'driver' && (
                <Link
                  href="/driver"
                  className={`${navLinkWide} ${pathname.startsWith('/driver') ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
                >
                  {t('driver')}
                </Link>
              )}
              <Link
                href="/favorites"
                className={`${navLinkWide} ${pathname.startsWith('/favorites') ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
              >
                {t('saved')}
              </Link>
              <Link
                href="/addresses"
                className={`${navLinkWide} ${pathname.startsWith('/addresses') ? 'font-semibold text-brand-600' : 'hidden text-stone-600 hover:text-stone-900 lg:inline'}`}
              >
                {t('addresses')}
              </Link>
              <Link
                href="/account"
                className={`${navLinkWide} ${pathname.startsWith('/account') ? 'font-semibold text-brand-600' : 'hidden text-stone-600 hover:text-stone-900 xl:inline'}`}
              >
                {t('account')}
              </Link>
              <Link
                href="/orders/my"
                className={`${navLinkWide} ${pathname.startsWith('/orders') ? 'font-semibold text-brand-600' : 'text-stone-600 hover:text-stone-900'}`}
              >
                {t('myOrders')}
              </Link>
              <span className="hidden items-center gap-1.5 sm:flex" title={user.email}>
                <span
                  aria-hidden
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700"
                >
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="font-semibold text-stone-800">{user.name}</span>
              </span>
              <PushNotificationButton />
              <button
                onClick={signOut}
                className={`${navLink} rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100`}
              >
                {t('signOut')}
              </button>
            </>
          )}
          <Link
            href="/cart"
            className={`${navLink} relative rounded-full bg-brand-600 px-3 py-2 font-semibold text-white hover:bg-brand-700 sm:px-4`}
          >
            {t('cart')}
            {count > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-stone-900 px-1 text-xs font-bold text-white">
                {count}
              </span>
            )}
          </Link>
          <ThemeSwitcher theme={theme} changeThemeAction={changeThemeAction} />
          <LocaleSwitcher changeLocaleAction={changeLocaleAction} />
        </nav>
      </div>
    </header>
  );
}
