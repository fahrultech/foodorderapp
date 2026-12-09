import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity';
import { Restaurant } from '../restaurants/restaurant.entity';
import { OrderItem } from './order-item.entity';
import { Payment } from '../payments/payment.entity';
import { StockDecrementEntry } from './stock-restock';
import { ORDER_NOTE_MAX_LENGTH } from './dto/create-order.dto';

export enum OrderStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  PREPARING = 'preparing',
  DELIVERING = 'delivering',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/**
 * Controlled vocabulary for WHY an order moved to `cancelled` (roadmap
 * Phase 20 — cancellation reason). The audit table records WHO/THROUGH-WHICH
 * path (source + actor); these codes are the human-meaningful "why" stored
 * on the order itself. Every path into `cancelled` MAY carry one; the stale
 * sweep always stamps `stale_timeout` because the machine knows its reason.
 * The migration's CHECK domain must stay in lockstep with these values.
 */
export enum OrderCancelReason {
  CUSTOMER_REQUEST = 'customer_request',
  OUT_OF_STOCK = 'out_of_stock',
  RESTAURANT_CLOSED = 'restaurant_closed',
  PAYMENT_FAILED = 'payment_failed',
  DELIVERY_ISSUE = 'delivery_issue',
  SUSPECTED_FRAUD = 'suspected_fraud',
  STALE_TIMEOUT = 'stale_timeout',
  OTHER = 'other',
}

/**
 * Query-shape indexes (roadmap Phase 4, session 32):
 * - (userId, createdAt)         — /orders/my: WHERE userId ORDER BY createdAt DESC
 * - (restaurantId, createdAt)   — portal inbox: WHERE restaurantId ORDER BY createdAt DESC
 * - (restaurantId, status)      — portal inbox per-status tab counts
 * restaurants.slug needs no new index: its UNIQUE constraint already ships a
 * btree index (verified via pg_constraint, DEVLOG session 32).
 */
@Index('IDX_orders_userId_createdAt', ['userId', 'createdAt'])
@Index('IDX_orders_restaurantId_createdAt', ['restaurantId', 'createdAt'])
@Index('IDX_orders_restaurantId_status', ['restaurantId', 'status'])
@Index('IDX_orders_driverId', ['driverId'])
@Index('IDX_orders_createdAt', ['createdAt'])
// Register-time receipt claim (Phase 24 #1): the adoption UPDATE searches
// exactly "the orphans for one proof email" — partial index over the live
// guest rows only, never a full orders scan per signup.
@Index('IDX_orders_contactEmail_guest', ['contactEmail'], { where: '"userId" IS NULL' })
@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Short human-readable code, e.g. #FO-8F3KQM (unique — see OrdersService.generateCode) */
  @Column({ unique: true })
  code: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  user: User;

  @Column({ nullable: true })
  userId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  restaurant: Restaurant;

  @Column()
  restaurantId: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'driverId',
    foreignKeyConstraintName: 'FK_orders_driverId_users_id',
  })
  driver: User | null;

  @Column({ nullable: true })
  driverId: string | null;

  @Column({ type: 'enum', enum: OrderStatus, default: OrderStatus.PENDING })
  status: OrderStatus;

  /**
   * Status-step timestamps for the customer tracking timeline (Phase 3).
   * Set once, when the order first enters that step — never overwritten, so
   * a cancelled-then-replayed transition can't corrupt the history. The
   * `pending` step is `createdAt`; these cover the rest of STATUS_FLOW.
   */
  @Column({ type: 'timestamp', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  preparingAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  deliveringAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt: Date | null;

  /**
   * WHY this order was cancelled (roadmap Phase 20). Controlled code from
   * `OrderCancelReason`; NULL when the cancelling actor gave no reason
   * (every pre-feature row and every bare cancel stays honest NULL).
   * Write-once like `cancelledAt`: only a path INTO `cancelled` may set it,
   * and the stale sweep stamps `stale_timeout` itself. DB CHECK pins the
   * domain to the enum values (migration AddOrderCancelReason).
   */
  @Column({ type: 'varchar', length: 24, nullable: true })
  cancelReasonCode: OrderCancelReason | null;

  /** Optional free-text detail beside the code (operator note). Trimmed to
   * NULL when blank; erased on account deletion like `note` — the code alone
   * survives erasure because it is a classification, not user content. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  cancelReasonText: string | null;

  @Column({ type: 'int', default: 0 })
  subtotalCents: number;

  /**
   * Promo discount actually applied at order creation, integer cents, always
   * relative to subtotalCents (never the delivery fee). 0 when no promo was
   * used. The code itself is stored as a TEXT snapshot, not an FK: promos may
   * later be renamed/removed, but the receipt must keep what was really applied.
   */
  @Column({ type: 'int', default: 0 })
  discountCents: number;

  /** Normalized (uppercase) promo code snapshot; null when no promo applied. */
  @Column({ type: 'varchar', length: 24, nullable: true })
  promoCode: string | null;

  /**
   * Stock ledger snapshot (restock-on-cancel): the units this order ACTUALLY
   * decremented at creation — [{ menuItemId, quantity }, ...] aggregated per
   * dish, written inside the create transaction. NULL = this order decremented
   * nothing (all lines unlimited, or a legacy row from before the stock column
   * existed), so cancelling it must return nothing. The DB CHECK pins the
   * shape to a jsonb array.
   */
  @Column({ type: 'jsonb', nullable: true })
  stockDecrements: StockDecrementEntry[] | null;

  /**
   * Exactly-once restock marker. Flipped NULL -> timestamp by the CAS inside
   * `restockCancelledOrder`; a second concurrent cancel sees it and skips.
   */
  @Column({ type: 'timestamp', nullable: true })
  stockRestockedAt: Date | null;

  @Column({ type: 'int', default: 0 })
  deliveryFeeCents: number;

  @Column({ type: 'int', default: 0 })
  totalCents: number;

  @Column()
  customerName: string;

  @Column()
  contactPhone: string;

  /**
   * Normalized (trimmed+lowercased) contact email collected at checkout —
   * the GUEST RECEIPT PROOF. `GET /orders/:id` unlocks for a bearer-less
   * viewer only when they present this exact value (owner token and ADMIN
   * bypass it). NULL on legacy rows and API orders that omitted the field:
   * such orders have no guest-view path, by design (no existence oracle).
   */
  @Column({ type: 'varchar', length: 254, nullable: true })
  contactEmail: string | null;

  @Column({ type: 'text' })
  deliveryAddress: string;

  /**
   * Immutable drop-off pin snapshot (session 160). Copied from the saved
   * delivery address's `latitude`/`longitude` at create time when the
   * customer picked a saved row; NULL for guest free-text orders and for
   * coordinate-less saved addresses. Like the TEXT snapshot above it never
   * follows later address-book edits — a receipt plots where the food ACTUALLY
   * went. Bounds CHECKs mirror the restaurant/address pair in the migration.
   */
  @Column({ type: 'double precision', nullable: true })
  dropoffLatitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  dropoffLongitude: number | null;

  /**
   * Kitchen instruction collected at checkout (Phase 22 #4). varchar(500):
   * the wire cap lives on CreateOrderDto (@MaxLength of the same width) and
   * the checkout textarea mirrors it — this column is the DB-side last
   * line of defence for every non-HTTP writer (seed). Trim/junk collapse
   * lives in `normalizeOrderNote`; the display surfaces gate on `note &&`,
   * so a blank-on-arrival note is stored NULL and renders nothing.
   */
  @Column({ type: 'varchar', length: ORDER_NOTE_MAX_LENGTH, nullable: true })
  note: string | null;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true, eager: true })
  items: OrderItem[];

  /**
   * Inverse-side list of payment attempts (session 183, Phase 23 #2).
   * Deliberately NOT eager and NOT cascading: it exists so the payments
   * LIST ladder can hydrate order + attempts in ONE statement
   * (`PaymentsService.loadOrderWithPayments`, the session-169 single-join
   * doctrine). Money writes stay owned by PaymentsService — a plain
   * orders.save() never touches these rows.
   */
  @OneToMany(() => Payment, (payment) => payment.order)
  payments: Payment[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
