import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
  Unique,
} from 'typeorm';

/**
 * Entity to track join requests for channels/groups with "join by request" enabled.
 * When a user sends a join request, it's saved here.
 * This allows the bot to verify if a user has at least requested to join,
 * even if the admin hasn't approved them yet.
 */
@Entity('join_requests')
@Unique(['userId', 'channelId']) // One request per user per channel
@Index(['userId']) // Fast lookup by user
@Index(['channelId']) // Fast lookup by channel
export class JoinRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'bigint' })
  userId: string;

  @Column({ type: 'bigint' })
  channelId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  username: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  firstName: string | null;

  @Column({ type: 'boolean', default: false })
  isApproved: boolean;

  @Column({ type: 'timestamp', nullable: true })
  approvedAt: Date | null;

  @CreateDateColumn()
  requestedAt: Date;
}
