import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { api, formatPrice, isApiDown } from '@/lib/api';
import type { RestaurantReviewsPage } from '@/lib/api';
import { todayWindow } from '@/lib/open-hours';
import ApiOffline from '@/components/ApiOffline';
import MenuBrowser from '@/components/MenuBrowser';
import Stars from '@/components/Stars';
import { getTranslations } from 'next-intl/server';
import { absoluteSiteUrl } from '@/lib/site';
import { restaurantJsonLd, serializeJsonLd } from '@/lib/json-ld';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;

  try {
    const restaurant = await api.getRestaurant(id);
    const title = `${restaurant.name} — FoodOrder`;
    const description =
      restaurant.description ||
      `Order ${restaurant.cuisine ? `${restaurant.cuisine} food` : 'food'} from ${restaurant.name}${
        restaurant.city ? ` in ${restaurant.city}` : ''
      }.`;
    const url = absoluteSiteUrl(`/restaurants/${restaurant.id}`);

    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: {
        type: 'website',
        title,
        description,
        url,
        siteName: 'FoodOrder',
        images: restaurant.imageUrl
          ? [{ url: restaurant.imageUrl, alt: restaurant.name }]
          : undefined,
      },
      twitter: {
        card: restaurant.imageUrl ? 'summary_large_image' : 'summary',
        title,
        description,
        images: restaurant.imageUrl ? [restaurant.imageUrl] : undefined,
      },
    };
  } catch (err) {
    if (isApiDown(err)) {
      // Transient outage: do NOT title this "not found" and do NOT noindex
      // it — the page is alive again the moment the API is, matching the
      // offline card the body will render.
      return { title: 'Restaurant temporarily unavailable — FoodOrder' };
    }
    return {
      title: 'Restaurant not found — FoodOrder',
      robots: { index: false, follow: false },
    };
  }
}

// NOTE: deliberately NO loading.tsx anywhere ABOVE this segment (neither
// here nor the root). A Suspense boundary from ANY parent level flushes the
// shell with HTTP 200 before the page promise settles, downgrading the
// `notFound()` below to a soft-404 — sitemap crawlers would see dead
// restaurant links as alive. Boundaries also duplicate resolved content in
// a hidden template, breaking strict-mode DOM asserts (proven live:
// map.spec's 'places pinned' locator resolved to 2 elements, session 77).
// States audits concluded zero route-level boundaries at current API
// latency; client surfaces (history/favorites) keep their own skeletons.

export default async function RestaurantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations('Restaurant');
  const common = await getTranslations('Common');
  let restaurant;
  try {
    restaurant = await api.getRestaurant(id);
  } catch (err) {
    // States audit: a dead link and a dead API are DIFFERENT news. Unknown /
    // removed restaurants (the API's own 4xx) answer the not-found page; a
    // network drop or 5xx renders the offline card so we never tell diners
    // a perfectly alive kitchen vanished.
    if (isApiDown(err)) {
      return <ApiOffline retryHref={`/restaurants/${id}`} />;
    }
    notFound();
  }
  // Review feed is best-effort: a page without reviews still renders (and the
  // rating shown is the server-recomputed one from the restaurant row).
  let reviews: RestaurantReviewsPage | null = null;
  try {
    reviews = await api.listRestaurantReviews(id, { limit: 10 });
  } catch {
    reviews = null;
  }

  // Open-hours display (session 68): the open/closed SIGNAL is the
  // server-derived `isOpenNow` (schedule when rows exist, legacy manual
  // toggle otherwise). Only the "today HH:MM-HH:MM" line is derived
  // client-side from the embedded schedule, in the restaurant's zone.
  const schedule = restaurant.hours ?? [];
  const hasSchedule = schedule.length > 0;
  const closedNow = (restaurant.isOpenNow ?? restaurant.isOpen) === false;
  const today = todayWindow(schedule, restaurant.timeZone);

  // Structured data (Phase 37 #1): built ONLY on the success path — the
  // dead/outage branches above returned early, so they ship no markup.
  const jsonLd = serializeJsonLd(restaurantJsonLd(restaurant));

  return (
    <div>
      <a href="/" className="text-sm font-medium text-brand-600 hover:underline">
        {t('allRestaurants')}
      </a>

      <section className="mt-4 flex flex-col gap-6 md:flex-row md:items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="h-44 w-full shrink-0 overflow-hidden rounded-2xl bg-stone-200 md:w-72">
          {restaurant.imageUrl ? (
            <img src={restaurant.imageUrl} alt={restaurant.name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-5xl">🍽️</div>
          )}
        </div>
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{restaurant.name}</h1>
          <p className="mt-1 text-sm text-stone-500">
            {[restaurant.cuisine, restaurant.city, restaurant.address].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-3 max-w-xl text-sm text-stone-600">{restaurant.description}</p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <span className="rounded-full bg-amber-100 px-3 py-1 font-bold text-amber-800">
              ★ {restaurant.rating.toFixed(1)}
              {restaurant.ratingCount > 0 ? ` · ${t('reviews', { count: restaurant.ratingCount })}` : ''}
            </span>
            {hasSchedule && (
              <span
                className={`rounded-full px-3 py-1 font-bold ${
                  closedNow
                    ? 'bg-red-100 text-red-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {closedNow ? t('closedNow') : t('openNow')}
              </span>
            )}
            {today && (
              <span className="rounded-full bg-stone-100 px-3 py-1">
                🕐 {t('todayHours', { opensAt: today.opensAt, closesAt: today.closesAt })}
              </span>
            )}
            {hasSchedule && !today && (
              <span className="rounded-full bg-stone-100 px-3 py-1">🕐 {t('closedToday')}</span>
            )}
            {/*
              Delivery ETA honesty (session 113): the observed pill rides the
              server-derived median; 'estimate' (and a failed aggregate read,
              null) keeps the curated "~N min" line BYTE-IDENTICAL to the
              pre-ETA markup — existing EN e2e pins stay valid untouched.
              Non-plural ICU params pass String(n) per the session-95 doctrine.
            */}
            {restaurant.deliveryEta?.source === 'observed' ? (
              <span
                className="rounded-full bg-emerald-100 px-3 py-1 font-bold text-emerald-800"
                data-testid="eta-observed"
                title={t('etaObservedTitle', { count: restaurant.deliveryEta.sampleCount })}
              >
                ⏱ {t('etaUsually', {
                  minutes: String(Math.max(1, Math.round(restaurant.deliveryEta.seconds / 60))),
                })}
              </span>
            ) : (
              <span className="rounded-full bg-stone-100 px-3 py-1" data-testid="eta-estimate">
                ⏱ ~{common('minutes', { count: restaurant.avgPrepMinutes })}
              </span>
            )}
            <span className="rounded-full bg-stone-100 px-3 py-1">
              🛵 {common('delivery', { price: formatPrice(restaurant.deliveryFeeCents) })}
            </span>
            <span className="rounded-full bg-stone-100 px-3 py-1">
              {common('minimumOrder', { price: formatPrice(restaurant.minOrderCents) })}
            </span>
          </div>
        </div>
      </section>

      {/* JSON-LD (Phase 37 #1): the LocalBusiness/Restaurant node over the
          SAME payload rendered below; SSR-only, so zero client-chunk change.
          serializeJsonLd escapes '<' so owner text can't break the tag. */}
      <script
        type="application/ld+json"
        data-testid="restaurant-json-ld"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />

      <MenuBrowser restaurant={restaurant} />

      <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="font-bold">{t('recentReviews')}</h2>
        {!reviews || reviews.total === 0 ? (
          <p className="mt-2 text-sm text-stone-500">
            {t('noReviews', { rating: restaurant.rating.toFixed(1) })}
          </p>
        ) : (
          <>
            <ul className="mt-3 space-y-4">
              {reviews.items.map((r) => (
                <li key={r.id} className="border-b border-stone-100 pb-4 last:border-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-bold">{r.reviewerName}</span>
                    <time className="text-xs text-stone-400" dateTime={r.createdAt}>
                      {r.createdAt.slice(0, 10)}
                    </time>
                  </div>
                  <Stars rating={r.rating} className="text-sm" />
                  {r.comment && <p className="mt-1 text-sm text-stone-600">{r.comment}</p>}
                  {r.reply && (
                    <div
                      data-testid="review-reply"
                      className="mt-2 rounded-lg border border-stone-200 bg-stone-50 p-3"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-xs font-bold text-stone-700">{t('ownerReply')}</span>
                        {r.repliedAt && (
                          <time className="text-[11px] text-stone-400" dateTime={r.repliedAt}>
                            {r.repliedAt.slice(0, 10)}
                          </time>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-stone-600">{r.reply}</p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {reviews.total > reviews.items.length && (
              <p className="mt-3 text-xs text-stone-400">
                {t('showingReviews', { shown: reviews.items.length, total: reviews.total })}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
