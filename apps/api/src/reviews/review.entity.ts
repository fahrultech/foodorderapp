import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Order } from '../orders/order.entity';
import { Restaurant } from '../restaurants/restaurant.entity';
import { User } from '../users/user.entity';

/**
 * One review, written by the customer of ONE completed order (Phase 3).
 * `orderId` is unique — a second review of the same order is a 409, enforced
 * by the DB, not just a pre-check. All three FKs cascade so deleting a user,
 * an order or a restaurant never leaves dangling reviews. `restaurantId` and
 * `userId` are denormalized from the order at insert time: the public
 * restaurant list and "my reviews" query their own column directly instead
 * of joining through orders.
 *
 * Session 150 (Phase 17 list-surface query-logger audit): the public feed is
 * `WHERE restaurantId ORDER BY createdAt DESC [LIMIT/OFFSET]` — the old
 * single-column IDX_reviews_restaurantId served the predicate but sorted the
 * restaurant's WHOLE review set per request (4.0ms scratch measurement on
 * 4k rows). The composite below serves the backward scan straight into the
 * LIMIT (0.17ms). It also replaces the single-column index (leftmost prefix
 * covers restaurantId-only predicates), keeping write amplification flat.
 */
@Entity('reviews')
@Unique('UQ_reviews_orderId', ['orderId'])
@Index('IDX_reviews_restaurantId_createdAt', ['restaurantId', 'createdAt'])
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  order: Order;

  @Column({ type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  restaurant: Restaurant;

  @Column({ type: 'uuid' })
  restaurantId: string;

  @Index('IDX_reviews_userId')
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: User;

  @Column({ type: 'uuid' })
  userId: string;

  /** 1..5 stars. Bounds are enforced by the DTO; the column just stores ints. */
  @Column({ type: 'int' })
  rating: number;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  /**
   * Owner's PUBLIC reply thread (one per review). Written and cleared only
   * via `PATCH`/`DELETE /reviews/:id/reply` by the restaurant's owner (or
   * ADMIN); `reply` and `repliedAt` move together (CHECK pairing). NULL = no
   * reply yet. Never part of the customer's GDPR personal export.
   */
  @Column({ type: 'varchar', length: 2000, nullable: true })
  reply: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  repliedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
