import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LATITUDE_MAX,
  LATITUDE_MIN,
  LONGITUDE_MAX,
  LONGITUDE_MIN,
} from '../../common/map-coordinates';

/**
 * Phone pattern shared with CreateOrderDto.contactPhone — one definition of
 * "dialable" across the API. Length cap matches the entity column (32).
 */
export const ADDRESS_PHONE_PATTERN = /^\+?[0-9 ()-]{7,20}$/;

/**
 * Body of `POST /users/me/addresses`. `userId` is not a DTO field — it comes
 * from the JWT subject, and the whitelist strips anything without a decorator.
 * `isDefault` is create-only (first row is forced default by the service);
 * moving the default afterwards goes through POST /:id/default, which keeps
 * the exactly-one-default invariant in one obvious place.
 */
export class CreateDeliveryAddressDto {
  @ApiProperty({ maxLength: 40, example: 'Home' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  label: string;

  @ApiProperty({ maxLength: 120 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  recipientName: string;

  @ApiProperty({ pattern: '\\+?[0-9 ()-]{7,20}' })
  @IsString()
  @Matches(ADDRESS_PHONE_PATTERN, { message: 'phone looks invalid' })
  phone: string;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address: string;

  // Optional map pin (session 160). PARTNER RULE is a service guard (see
  // `resolveCoordinatePair`) — class-validator cannot express cross-field
  // both-or-neither; the bounds below match the migration CHECKs.
  @ApiPropertyOptional({
    type: 'number',
    minimum: LATITUDE_MIN,
    maximum: LATITUDE_MAX,
    example: -6.2088,
    description: 'WGS84 decimal degrees; must come with `longitude`.',
  })
  @IsOptional()
  @IsNumber({}, { message: 'latitude must be a number' })
  @Min(LATITUDE_MIN)
  @Max(LATITUDE_MAX)
  latitude?: number | null;

  @ApiPropertyOptional({
    type: 'number',
    minimum: LONGITUDE_MIN,
    maximum: LONGITUDE_MAX,
    example: 106.8456,
    description: 'WGS84 decimal degrees; must come with `latitude`.',
  })
  @IsOptional()
  @IsNumber({}, { message: 'longitude must be a number' })
  @Min(LONGITUDE_MIN)
  @Max(LONGITUDE_MAX)
  longitude?: number | null;

  @ApiPropertyOptional({ description: 'Create-only; promote afterwards via POST /users/me/addresses/{id}/default' })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

/**
 * Body of `PATCH /users/me/addresses/:id`. Every field optional; the service
 * rejects an empty patch with 400 (same convention as PATCH /users/me) and
 * deliberately does NOT accept `isDefault`/`userId`/`id` — whitelist strips
 * them, the default route owns the flag.
 */
export class UpdateDeliveryAddressDto {
  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  label?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  recipientName?: string;

  @ApiPropertyOptional({ pattern: '\\+?[0-9 ()-]{7,20}' })
  @IsOptional()
  @IsString()
  @Matches(ADDRESS_PHONE_PATTERN, { message: 'phone looks invalid' })
  phone?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  address?: string;

  // Optional map pin (session 160). Same bounds as create; the service
  // partner guard reads an EXPLICIT `null` pair as "clear the pin" and a
  // half pair as a 400 (both keys missing = pair untouched).
  @ApiPropertyOptional({
    type: 'number',
    minimum: LATITUDE_MIN,
    maximum: LATITUDE_MAX,
    description: 'WGS84 decimal degrees; must come with `longitude` (both null clears the pin).',
  })
  @IsOptional()
  @IsNumber({}, { message: 'latitude must be a number' })
  @Min(LATITUDE_MIN)
  @Max(LATITUDE_MAX)
  latitude?: number | null;

  @ApiPropertyOptional({
    type: 'number',
    minimum: LONGITUDE_MIN,
    maximum: LONGITUDE_MAX,
    description: 'WGS84 decimal degrees; must come with `latitude` (both null clears the pin).',
  })
  @IsOptional()
  @IsNumber({}, { message: 'longitude must be a number' })
  @Min(LONGITUDE_MIN)
  @Max(LONGITUDE_MAX)
  longitude?: number | null;
}
