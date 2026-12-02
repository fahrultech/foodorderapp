import { BadRequestException } from '@nestjs/common';

/**
 * WGS84 decimal-degree bounds. THE single definition — restaurant pins and
 * delivery-address pins validate against the same numbers, and the migration
 * CHECK domains mirror them exactly (each column checked independently so a
 * half-written pair blocked at the API layer still cannot produce
 * out-of-earth geometry via raw SQL).
 */
export const LATITUDE_MIN = -90;
export const LATITUDE_MAX = 90;
export const LONGITUDE_MIN = -180;
export const LONGITUDE_MAX = 180;

/**
 * MAP-PIN PARTNER GUARD (session 70 idiom, shared since session 160):
 * a lone latitude or longitude is useless geometry, class-validator cannot
 * express it cross-field, and the DB CHECKs would happily accept a half
 * pair — so the service is the single place that decides. Update semantics:
 * the pair is replaced CLEANLY — either BOTH coordinates (set/move the pin)
 * or BOTH explicit `null` (clear it). Any half pair (one value + one
 * null/missing) is a 400.
 */
export function resolveCoordinatePair(
  dto: { latitude?: number | null; longitude?: number | null },
  forUpdate: boolean,
): { latitude: number | null; longitude: number | null } {
  const lat = dto.latitude ?? null;
  const lng = dto.longitude ?? null;
  if ((lat === null) !== (lng === null)) {
    throw new BadRequestException(
      forUpdate
        ? 'latitude and longitude must be provided together (both null clears the map pin)'
        : 'latitude and longitude must be provided together',
    );
  }
  return { latitude: lat, longitude: lng };
}
