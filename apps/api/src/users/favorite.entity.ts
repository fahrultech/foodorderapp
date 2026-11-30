import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from './user.entity';
import { MenuItem } from '../menu/menu-item.entity';

/**
 * One "heart" a customer put on one dish. The composite unique keeps a dish
 * from being favorited twice; both FKs cascade, so deleting a user or a dish
 * cleans the row up automatically (owner menu deletes must not leave
 * dangling hearts).
 *
 * Session 150 (Phase 17 list-surface query-logger audit): the list read is
 * `WHERE userId ORDER BY createdAt DESC`; the UNIQUE (userId, menuItemId)
 * prefix served the predicate but forced a per-request sort (20.7ms at
 * 1.5M-row scratch scale). The composite below served it at 9.6ms.
 */
@Entity('user_favorites')
@Unique('UQ_user_favorites_userId_menuItemId', ['userId', 'menuItemId'])
@Index('IDX_user_favorites_userId_createdAt', ['userId', 'createdAt'])
export class Favorite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: User;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => MenuItem, { onDelete: 'CASCADE' })
  menuItem: MenuItem;

  @Column({ type: 'uuid' })
  menuItemId: string;

  @CreateDateColumn()
  createdAt: Date;
}
