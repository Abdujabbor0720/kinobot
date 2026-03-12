import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

// Subscription type (public, private, request)
export enum ChannelType {
  PUBLIC = 'public',
  PRIVATE = 'private',
  REQUEST = 'request', // Zayafka-based (join by request)
}

// Chat type (channel or group)
export enum ChatType {
  CHANNEL = 'channel',
  GROUP = 'group',
  SUPERGROUP = 'supergroup',
}

@Entity('mandatory_channels')
export class MandatoryChannel {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'bigint', unique: true })
  telegramId: string;

  @Column({ type: 'varchar', length: 255 })
  link: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({
    type: 'enum',
    enum: ChannelType,
    default: ChannelType.PUBLIC,
  })
  type: ChannelType;

  @Column({
    type: 'enum',
    enum: ChatType,
    default: ChatType.CHANNEL,
  })
  chatType: ChatType;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;
}
