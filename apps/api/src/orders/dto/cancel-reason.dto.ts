import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { OrderCancelReason } from '../order.entity';

/**
 * Optional body on EVERY path into `cancelled`:
 *   POST /orders/:id/cancel                    (customer self-cancel)
 *   PATCH /restaurants/:id/orders/:orderId/status (owner portal / admin bypass)
 *   PATCH /orders/:id/status                  (ADMIN backdoor)
 *
 * All fields are OPTIONAL — a bare cancel (no body, `{}`, or the pre-feature
 * clients) stays legal and records NULL/NULL. The status itself is NOT part
 * of this DTO: it stays on the query string exactly where it already was
 * (wire-compatible with every existing caller). Because the routes gained a
 * DTO, a body key outside these two is whitelist-STRIPPED, not an error —
 * identity/status smuggling is still inert (session 145 contract preserved,
 * now enforced by the whitelist instead of by absence).
 *
 * `reasonCode` must be one of the `OrderCancelReason` values (the DB CHECK
 * pins the same domain). `reasonText` is free text; blank/whitespace-only
 * trims to NULL at the service layer, never a silent empty string. Junk
 * codes answer a clean pipe 400 BEFORE the service touches a row.
 */
export class CancelReasonDto {
  @ApiPropertyOptional({
    enum: OrderCancelReason,
    enumName: 'OrderCancelReason',
    description:
      'Controlled reason code for the cancellation. Ignored (and the request rejected) on a non-cancel transition. Must be one of the OrderCancelReason values.',
  })
  @IsOptional()
  @IsIn(Object.values(OrderCancelReason), {
    message: `reasonCode must be one of: ${Object.values(OrderCancelReason).join(', ')}`,
  })
  reasonCode?: OrderCancelReason;

  @ApiPropertyOptional({
    type: 'string',
    maxLength: 255,
    description:
      'Optional free-text detail beside the code (operator note). Whitespace-only trims to NULL. Erased on account deletion.',
  })
  @IsOptional()
  @IsString({ message: 'reasonText must be a string' })
  @MaxLength(255, { message: 'reasonText must be at most 255 characters' })
  reasonText?: string;
}
