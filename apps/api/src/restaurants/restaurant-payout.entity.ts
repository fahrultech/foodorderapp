import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Restaurant } from './restaurant.entity';
import { User } from '../users/user.entity';

/**
 * Owner payout ledger (docs/ROADMAP.md Phase 19, Product loop, session 156):
 * one row per manually CLOSED accounting period. APPEND-ONLY — there is no
 * update or delete path anywhere in the API; a wrong close is corrected by a
 * later entry, never by rewriting history.
 *
 * The money triangle is self-verifying at the DB level: `netCents` can never
 * disagree with `grossCents - commissionCents` (CHECK), the id snapshot is
 * always a jsonb ARRAY whose length equals `orderCount` (CHECK), and the
 * window is half-open [periodStart, periodEnd) over `orders.completedAt` —
 * `PayoutsService.closePeriod` refuses any new window that OVERLAPS an
 * existing one for the restaurant, so a completed order can never be paid
 * out twice (the UNIQUE triple is the concurrent-re-close backstop).
 *
 * `closedById` is a SET NULL audit trail: removing the admin account never
 * erases the ledger entry.
 */
@Entity('restaurant_payouts')
@Unique('UQ_restaurant_payouts_window', ['restaurantId', 'periodStart', 'periodEnd'])
export class RestaurantPayout {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurantId' })
  restaurant: Restaurant;

  /** Inclusive window start over orders.completedAt. */
  @Column({ type: 'timestamp' })
  periodStart: Date;

  /** Exclusive window end over orders.completedAt. */
  @Column({ type: 'timestamp' })
  periodEnd: Date;

  /** SUM(totalCents) of the completed orders in the window. Integer cents. */
  @Column({ type: 'int' })
  grossCents: number;

  /** grossCents x commissionBps / 10000, rounded half-up, at CLOSE time. */
  @Column({ type: 'int' })
  commissionCents: number;

  /** grossCents - commissionCents (CHECK-enforced, never an independent input). */
  @Column({ type: 'int' })
  netCents: number;

  /** How many orders the snapshot covers; always = jsonb_array_length(orderIds). */
  @Column({ type: 'int' })
  orderCount: number;

  /**
   * Snapshot of the completed order ids this payout paid out (uuid strings).
   * Text ids, not FKs: the ledger must survive order history churn exactly
   * like the promoCode snapshot on orders does.
   */
  @Column({ type: 'jsonb' })
  orderIds: string[];

  /** Admin who closed the period (SET NULL if the account is later deleted). */
  @Column({ type: 'uuid', nullable: true })
  closedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'closedById' })
  closedBy: User | null;

  @CreateDateColumn()
  createdAt: Date;
}
