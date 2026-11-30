'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth';
import { useFavorites } from '@/lib/favorites';
import { formatPrice } from '@/lib/api';
import type { FavoriteDish, MenuItem } from '@/lib/api';
import AddToCartButton from '@/components/AddToCartButton';
import FavoriteButton from '@/components/FavoriteButton';
import StockBadge from '@/components/StockBadge';

/** Reshape an API favorite row into the cart component's MenuItem props. */
function toMenuItem(f: FavoriteDish): MenuItem {
  return {
    id: f.menuItemId,
    name: f.name,
    description: f.description,
    priceCents: f.priceCents,
    category: f.category,
    imageUrl: f.imageUrl,
    isAvailable: f.isAvailable,
    prepMinutes: f.prepMinutes,
    restaurantId: f.restaurantId,
    stock: f.stock ?? null,
  };
}

interface RestaurantGroup {
  restaurantId: string;
  restaurantName: string;
  items: FavoriteDish[];
}

/**
 * Bucket the flat rows by restaurant, preserving encounter order. The API
 * returns favorites newest-first (createdAt DESC, served by the
 * session-150 composite index), so first encounter per restaurant is that
 * restaurant's newest heart: sections land most-recently-saved first and
 * rows inside each section stay newest-first, with ZERO extra sorting.
 */
function groupByRestaurant(items: FavoriteDish[]): RestaurantGroup[] {
  const byId = new Map<string, RestaurantGroup>();
  for (const f of items) {
    let g = byId.get(f.restaurantId);
    if (!g) {
      g = { restaurantId: f.restaurantId, restaurantName: f.restaurantName, items: [] };
      byId.set(f.restaurantId, g);
    }
    g.items.push(f);
  }
  return [...byId.values()];
}

export default function FavoritesPage() {
  const { status, user } = useAuth();
  const { items, loaded, error, refresh } = useFavorites();
  const t = useTranslations('Favorites');
  const c = useTranslations('Common');
  const th = useTranslations('Header');
  const m = useTranslations('Menu');
  const locale = useLocale();

  const pending = status === 'loading' || (status === 'signedIn' && !loaded);
  const groups = useMemo(() => groupByRestaurant(items), [items]);

  return (
    <section>
      <h1 className="text-2xl font-bold">
        {t('title')} <span aria-hidden>♥</span>
      </h1>

      {/* A failed load is NOT an empty list: tell the user why instead of
          rendering the "Nothing saved" card over stale/absent data. */}
      {status === 'signedIn' && !pending && error && (
        <div
          role="alert"
          data-testid="favorites-error"
          className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center"
        >
          <p className="text-lg font-semibold text-rose-800">{t('loadError')}</p>
          <p className="mt-1 text-sm text-rose-700">{error}</p>
          <button
            onClick={() => void refresh()}
            className="mt-4 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
          >
            {c('retry')}
          </button>
        </div>
      )}

      {status === 'guest' && (
        <div className="mt-8 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-10 text-center">
          <p className="text-lg font-semibold text-stone-700">{t('gateTitle')}</p>
          <p className="mt-1 text-sm text-stone-500">
            {t('gateBody')}
          </p>
          <Link
            href="/login?next=%2Ffavorites"
            className="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {th('signIn')}
          </Link>
        </div>
      )}

      {/* Loading-states pass (roadmap Phase 9): the skeleton carries the
          established animate-pulse idiom (orders history, session 77/91
          surfaces) and a stable testid so e2e can pin "skeleton during the
          fetch, content or honest empty/error after it — never a mid-load
          empty card". */}
      {pending && (
        <ul
          className="mt-8 space-y-3"
          data-testid="favorites-skeleton"
          aria-busy="true"
          aria-label={t('loadingAria')}
        >
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-24 animate-pulse rounded-2xl bg-stone-100" aria-hidden />
          ))}
        </ul>
      )}

      {status === 'signedIn' && !pending && !error && items.length === 0 && (
        <div
          className="mt-8 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-10 text-center"
          data-testid="favorites-empty"
        >
          <p className="text-lg font-semibold text-stone-700">
            {user ? t('emptyWithName', { name: user.name }) : t('emptyNoName')}
          </p>
          <p className="mt-1 text-sm text-stone-500">
            {t('emptyBody')}
          </p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
          >
            {t('browseCta')}
          </Link>
        </div>
      )}

      {/* Favorites list polish (Phase 18): rows grouped per restaurant with a
          linked section header + dish count, and the storefront StockBadge
          pill mirrored on each line (the favorites read already carries
          `stock`, session 74). No API change. */}
      {status === 'signedIn' && !pending && items.length > 0 && (
        <div className="mt-8 space-y-8" data-testid="favorites-groups">
          {groups.map((g) => (
            <section key={g.restaurantId} data-testid="favorites-restaurant-group">
              <h2 className="text-lg font-bold">
                <Link
                  href={`/restaurants/${g.restaurantId}`}
                  className="text-brand-700 hover:underline"
                >
                  {g.restaurantName}
                </Link>
                <span className="ml-2 text-sm font-normal text-stone-500" data-testid="favorites-group-count">
                  {m('dishCount', { count: g.items.length })}
                </span>
              </h2>
              <ul className="mt-3 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
                {g.items.map((f) => (
                  <li key={f.menuItemId} className="flex items-center gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold">
                        {f.name}
                        <StockBadge item={f} />
                      </h3>
                      {f.description && (
                        <p className="mt-0.5 truncate text-sm text-stone-500">{f.description}</p>
                      )}
                      <p className="mt-1 text-sm">
                        <span className="text-stone-400">
                          {t('savedOn', { date: new Date(f.favoritedAt).toLocaleDateString(locale) })}
                          {f.isAvailable ? '' : ` ${t('unavailable')}`}
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">{formatPrice(f.priceCents)}</p>
                      <div className="mt-2 flex items-center justify-end gap-1">
                        <FavoriteButton menuItemId={f.menuItemId} />
                        <AddToCartButton
                          item={toMenuItem(f)}
                          restaurant={{ id: f.restaurantId, name: f.restaurantName }}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
