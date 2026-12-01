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
import { MenuItem } from '../menu/menu-item.entity';
import { User } from '../users/user.entity';
import { City } from '../cities/city.entity';

@Entity('restaurants')
export class Restaurant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Owner (restaurants.ownerId); null for platform-seeded restaurants. */
  @Index('IDX_restaurants_ownerId')
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  owner: User;

  @Column({ unique: true })
  slug: string;

  @Column()
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ nullable: true })
  cuisine: string;

  @Column({ nullable: true })
  city: string;

  /** Registry-backed city scope; `city` remains the read-friendly name snapshot. */
  @Index('IDX_restaurants_cityId')
  @Column({ type: 'uuid', nullable: true })
  cityId: string | null;

  @ManyToOne(() => City, (city) => city.restaurants, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'cityId' })
  cityEntity: City | null;

  @Column({ nullable: true })
  address: string;

  /**
   * Map pin (Phase 5 "Map view of restaurants", session 70): WGS84 decimal
   * degrees, nullable — a restaurant WITHOUT coordinates simply never appears
   * on the map. DB CHECKs mirror the DTO bounds (-90..90 / -180..180) so a
   * bypassed validation can never store nonsense geometry.
   */
  @Column({ type: 'double precision', nullable: true })
  latitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude: number | null;

  @Column({ nullable: true })
  imageUrl: string;

  /**
   * Display rating: the seed/curated value until the FIRST review lands, then
   * the recomputed average of `reviews.rating` (2 decimals) — the ONLY writer
   * is `ReviewsService.recomputeRating`, never a client. `ratingCount === 0`
   * means "no reviews yet" (UI shows this as the platform-level score).
   */
  @Column({ type: 'float', default: 4.5 })
  rating: number;

  /** How many reviews currently feed `rating`. Recomputed on every review write. */
  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Column({ type: 'int', default: 0 })
  deliveryFeeCents: number;

  @Column({ type: 'int', default: 0 })
  minOrderCents: number;

  @Column({ type: 'int', default: 30 })
  avgPrepMinutes: number;

  /**
   * Platform commission in INTEGER BASIS POINTS (0..3000, DB CHECK mirrors
   * the DTO bounds; session 156). `select: false` keeps it out of EVERY
   * default read — public restaurant payloads never carry the commission
   * contract. Only two paths touch it: the ADMIN-only close-period payout
   * math (explicit projection) and an ADMIN PATCH of this restaurant.
   */
  @Column({ type: 'int', default: 0, select: false })
  commissionBps: number;

  /**
   * LEGACY manual toggle — the ONLY open signal for restaurants WITHOUT a
   * `restaurant_hours` schedule. Once the weekly schedule has rows,
   * `isOpenNow` is derived from it (see open-hours.ts) and this column stops
   * mattering for the derived status.
   */
  @Column({ default: true })
  isOpen: boolean;

  /**
   * IANA zone the open-hours windows are interpreted in (null = server-local).
   * Validated on write via `isValidTimeZone` — never trusted from a raw read.
   */
  @Column({ type: 'varchar', length: 64, nullable: true })
  timeZone: string | null;

  @OneToMany(() => MenuItem, (item) => item.restaurant)
  menuItems: MenuItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
