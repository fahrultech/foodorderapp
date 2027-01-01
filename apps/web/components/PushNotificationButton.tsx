'use client';

import { usePushNotifications } from '@/lib/push-notifications';

export default function PushNotificationButton() {
  const { state, error, enable, disable } = usePushNotifications();

  if (state === 'loading') {
    // Session 262: the skeleton matches the widened 44x44 bell below.
    return <span className="h-11 w-11 rounded-full bg-stone-100" aria-hidden />;
  }

  const isOn = state === 'on';
  const busy = state === 'working';
  /* Session 192 (Phase 24 #4 slice 3): condition-split. The state-eligibility
     half (unsupported/unavailable/blocked) is genuine VALIDITY and stays a
     native disabled rung; `busy` is the in-flight half, now aria-disabled +
     aria-busy so focus survives the repaint — the onClick guard is the
     refusal (session 190 doctrine: the native attribute used to be it). */
  const ineligible =
    state === 'unsupported' || state === 'unavailable' || state === 'blocked';
  const label = isOn ? 'Disable notifications' : 'Enable notifications';
  const title =
    state === 'unsupported'
      ? 'Browser notifications are not supported here'
      : state === 'unavailable'
        ? 'Notifications are not configured on this server'
        : state === 'blocked'
          ? 'Notifications are blocked in your browser settings'
          : error || label;

  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      aria-pressed={isOn}
      disabled={ineligible || undefined}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      data-testid="push-bell"
      onClick={() => {
        if (busy || ineligible) return;
        void (isOn ? disable() : enable());
      }}
      // Session 262 (Phase 40 #1): 44x44 (was 36x36). The disabled-by-
      // validity arm (unsupported/unavailable/blocked) keeps the same box so
      // the row never jumps when the probe answers.
      className={`flex h-11 w-11 items-center justify-center rounded-full text-base transition ${
        isOn
          ? 'bg-brand-100 text-brand-700 hover:bg-brand-200'
          : 'text-stone-600 hover:bg-stone-100'
      } disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-wait aria-disabled:opacity-50`}
    >
      <span aria-hidden>{busy ? '…' : isOn ? '🔔' : '🔕'}</span>
    </button>
  );
}
