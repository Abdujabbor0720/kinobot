import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('movies')
@Index('IDX_MOVIE_CODE', ['code']) // B-tree index for O(log n) search
export class Movie {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'bigint' })
  messageId: string;

  @Column({ type: 'bigint' })
  sourceChannelId: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  title: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
