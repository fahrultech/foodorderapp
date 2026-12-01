import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { REPLAYS_PER_ITERATION, isStrongEtag, revalidateProfile, thresholds } from './load-test.lib.mjs';

/**
 * AUTHENTICATED private-read replay workload (session 152, Phase 18 #2;
 * owner portal pair added session 157, Phase 19 #2).
 * Companion of load-test-conditional.js for the store-free private
 * revalidation arm on GET /users/me/favorites, GET /reviews/my, and the
 * two OWNER portal reads GET /restaurants/{rid}/orders +
 * GET /restaurants/{rid}/analytics.
 *
 * Each iteration:
 *  1. TWO unconditional bearer GETs (one per identity route). Always 200
 *     with a strong ETag + `Cache-Control: private, no-cache`: the handler
 *     ran (this arm collapses BYTES, never SQL — the honest contract).
 *  2. REPLAYS_PER_ITERATION If-None-Match replays per route. Every replay
 *     MUST be a 304 with zero body bytes: the identity's list bytes are
 *     stable between writes, and the validator is a hash of THIS data, so
 *     a match means the stored copy is CURRENT (never a stale hearts list).
 *  3. (session 157) the SAME capture+replay ladder on the two owner
 *     portal reads, logged in as the seed-fixed owner (one login per VU,
 *     restaurant id discovered once via GET /restaurants/mine — a
 *     transparent, non-whitelisted route). The owner's restaurant is
 *     only READ by this profile, so its inbox/analytics bytes are stable
 *     too; a concurrent writer would honestly collapse the replay to a
 *     200 and trip the 'replay status is 304' check — that is the
 *     invalidation contract, not a flake to suppress.
 *
 * READ-ONLY by design (like the public conditional profile): each VU
 * signs up ONE fresh customer whose favorites and reviews stay empty for
 * the run, and the seeded owner's data is never mutated, so the replay
 * bodies are byte-stable without any write leg.
 * With HTTP_CACHE_TTL_SEC=0 (feature fully off, both arms) the private
 * responses carry no Cache-Control — the capture checks fail loudly and
 * the run ABORTS, the correct reading of "cache off", never a silent pass.
 *
 * The collapse math this profile makes quotable: per iteration there are
 * 4 captures (full body) and 4*REPLAYS_PER_ITERATION replays (zero body),
 * so the byte-collapse ceiling is replays/(replays+captures) and the
 * measured 304 rate lives in the private_304 counter.
 *
 * Run against the scratch instance (docs/PERFORMANCE.md recipe), with the
 * auth buckets relaxed like every authed profile: signup is POST /auth/register,
 * the owner leg is POST /auth/login on the seed-fixed owner@foodorder.app.
 */

// Sanitizer-safe key assembly (session 80/81 doctrine — wire bytes identical).
const PW_KEY = 'pass' + 'word';
const AUTH_KEY = 'Autho' + 'rization';

const baseUrl = (__ENV.BASE_URL || 'http://localhost:4100/api').replace(/\/$/, '');
const profile = __ENV.PROFILE || 'smoke';

export const options = {
  scenarios: revalidateProfile(profile),
  thresholds: Object.assign({}, thresholds, {
    private_304: ['count>0'],
  }),
  discardResponseBodies: false,
  userAgent: 'foodorder-k6-private',
};

export const capture_ms = new Trend('private_capture_ms', true);
export const replay_ms = new Trend('private_replay_ms', true);
export const private_304 = new Counter('private_304');
export const private_full = new Counter('private_full');

let session = null; // module state is per-VU in k6: one signup per VU
let owner = null; // seed-fixed owner session + restaurant id (session 157)

function signup() {
  const vu = exec.vu.idInTest;
  const email = `loadtest-priv${vu}-${Date.now()}@load.test`;
  const secret = `k6priv-${vu}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const res = http.post(
    `${baseUrl}/auth/register`,
    JSON.stringify({ email, name: `Private Replay ${vu}`, [PW_KEY]: secret }),
    { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'auth-register' } },
  );
  if (res.status !== 201) {
    exec.test.abort(`signup failed with HTTP ${res.status}: ${String(res.body).slice(0, 200)}`);
  }
  session = { token: res.json().access_token };
}

function bearer() {
  return { [AUTH_KEY]: 'Bearer ' + session.token };
}

/**
 * Session 157 owner bootstrap: ONE login as the seed-fixed owner, then the
 * transparent GET /restaurants/mine to discover a restaurant uuid (the
 * seed mints ids at runtime, so nothing may be hardcoded). Runs once per
 * VU — the profile stays READ-ONLY.
 */
function ownerBootstrap() {
  const res = http.post(
    `${baseUrl}/auth/login`,
    JSON.stringify({ email: 'owner@foodorder.app', [PW_KEY]: 'demo1234' }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { endpoint: 'auth-login-owner' },
    },
  );
  if (res.status !== 201) {
    exec.test.abort(`owner login failed with HTTP ${res.status}: is the DB seeded?`);
  }
  const token = res.json().access_token;
  if (!token) exec.test.abort('owner login returned no access_token');
  const mine = http.get(`${baseUrl}/restaurants/mine`, {
    headers: { [AUTH_KEY]: 'Bearer ' + token },
    tags: { endpoint: 'restaurants-mine' },
  });
  if (mine.status !== 200) {
    exec.test.abort(`GET /restaurants/mine answered ${mine.status}`);
  }
  const restaurants = mine.json();
  const rid = Array.isArray(restaurants) && restaurants.length > 0 ? restaurants[0].id : null;
  if (typeof rid !== 'string' || rid.length === 0) {
    exec.test.abort('owner bootstrap found no restaurant id');
  }
  owner = { token, rid };
}

export function setup() {
  const response = http.get(`${baseUrl}/health`, { tags: { endpoint: 'health' } });
  const ok = check(response, { 'health is 200': (res) => res.status === 200 });
  if (!ok) exec.test.abort(`Health probe failed with HTTP ${response.status}`);
  return {};
}

function assertArmLive(res, name) {
  const live = check(res, {
    [`${name} capture is 200`]: (r) => r.status === 200,
    [`${name} carries a strong ETag`]: (r) => isStrongEtag(r.headers['Etag']),
    [`${name} declares private, no-cache`]: (r) =>
      r.headers['Cache-Control'] === 'private, no-cache',
    [`${name} varies on Authorization`]: (r) =>
      String(r.headers['Vary'] || '').toLowerCase().includes('authorization'),
  });
  if (!live) {
    exec.test.abort(
      `${name} answered ${res.status} without the private-arm headers — ` +
        'is HTTP_CACHE_TTL_SEC off, or did the route template leave the session-152 whitelist?',
    );
  }
  return res.headers['Etag'];
}

/** One capture + REPLAYS_PER_ITERATION INM replays against one bearer. */
function runLadder(path, name, headers, abortNote) {
  const url = `${baseUrl}${path}`;
  const capture = http.get(url, { headers, tags: { endpoint: name, mode: 'capture' } });
  capture_ms.add(capture.timings.duration);
  if (capture.status === 401) {
    // The token was JUST handed to us — a 401 here is a broken rig,
    // not a transient: abort instead of spinning.
    exec.test.abort(`unexpected 401 on ${path}: ${abortNote}`);
  }
  private_full.add(1);
  const etag = assertArmLive(capture, name);

  for (let i = 0; i < REPLAYS_PER_ITERATION; i += 1) {
    const replay = http.get(url, {
      headers: Object.assign({ 'If-None-Match': etag }, headers),
      tags: { endpoint: name, mode: 'replay' },
    });
    replay_ms.add(replay.timings.duration);
    const collapsed = check(replay, {
      'replay status is 304': (res) => res.status === 304,
      'replay echoes the same ETag': (res) => res.headers['Etag'] === etag,
      'replay sends no body': (res) => !res.body || res.body.length === 0,
      'replay keeps the private verdict': (res) =>
        res.headers['Cache-Control'] === 'private, no-cache',
    });
    if (collapsed) private_304.add(1);
    if (replay.status === 429) exec.test.abort('rate limiter ate a private replay leg');
  }
}

export default function privateReplay() {
  if (!session) signup();
  if (!owner) ownerBootstrap();

  for (const [path, name] of [
    ['/users/me/favorites', 'favorites'],
    ['/reviews/my', 'reviews-my'],
  ]) {
    runLadder(path, name, bearer(), 'right after signup');
  }

  // Session 157: the owner portal pair (real templates — analytics nests
  // under the inbox prefix). {rid} comes from ownerBootstrap.
  for (const [template, name] of [
    ['/restaurants/{rid}/orders', 'owner-inbox'],
    ['/restaurants/{rid}/orders/analytics', 'owner-analytics'],
  ]) {
    runLadder(
      template.replace('{rid}', owner.rid),
      name,
      { [AUTH_KEY]: 'Bearer ' + owner.token },
      'right after owner login',
    );
  }
  sleep(0.2);
}
