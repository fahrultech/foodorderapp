/**
 * The API origin used by server-side metadata feeds — a BYTE-IDENTICAL twin
 * of the `API_URL` const in `lib/api.ts` (session 243), NOT a re-export.
 *
 * WHY a twin instead of moving the const (the client-bundle doctrine):
 * `lib/api.ts` rides the SHARED client chunk graph, and the bundle-budget
 * table (session 177 adoptions) carries CI-band-top numbers with ZERO real
 * headroom — any edit to the client-side graph is a uniform +N across all
 * twenty budgeted routes and buys a documented re-adopt cycle. The sitemap
 * snapshot module needs the origin at PR-time under NODE, and node's
 * strip-only type mode cannot execute `lib/api.ts` at all (its ApiError
 * uses TS PARAMETER PROPERTIES, which strip-only mode rejects). So the
 * pure module imports THIS file, and the selftest
 * `e2e/sitemap-snapshot.test.mjs` fails CI the moment the two definitions
 * drift apart — the exact "fallback literal byte-equal across its homes"
 * pattern session 233 established for the SITE origin.
 *
 * Build-time vs runtime truth (docs/ARCHITECTURE.md deploy-environment
 * contract, session 240): NEXT_PUBLIC_* keys that exist at BUILD time are
 * INLINED into both bundles — overriding the origin needs a CI-clean rebuild.
 */
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export { API_URL };
