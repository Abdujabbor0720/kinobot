import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MandatoryChannel, ChannelType, ChatType } from '../entities';
import { RedisService } from '../redis';

@Injectable()
export class ChannelService {
  private readonly logger = new Logger(ChannelService.name);

  constructor(
    @InjectRepository(MandatoryChannel)
    private readonly channelRepository: Repository<MandatoryChannel>,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Add a new mandatory channel/group
   */
  async addChannel(
    telegramId: string,
    link: string,
    title: string,
    type: ChannelType = ChannelType.PUBLIC,
    chatType: ChatType = ChatType.CHANNEL,
  ): Promise<MandatoryChannel> {
    // Check if channel already exists
    const existing = await this.channelRepository.findOne({
      where: { telegramId },
    });

    let channel: MandatoryChannel;

    if (existing) {
      // Update existing channel
      existing.link = link;
      existing.title = title;
      existing.type = type;
      existing.chatType = chatType;
      existing.isActive = true;
      this.logger.log(`Updated channel/group: ${title} (${telegramId})`);
      channel = await this.channelRepository.save(existing);
    } else {
      channel = this.channelRepository.create({
        telegramId,
        link,
        title,
        type,
        chatType,
        isActive: true,
      });

      this.logger.log(`Added new channel/group: ${title} (${telegramId})`);
      channel = await this.channelRepository.save(channel);
    }

    // Invalidate cache when channels change
    await this.redisService.invalidateMandatoryChannels();
    
    return channel;
  }

  /**
   * Remove a mandatory channel
   */
  async removeChannel(telegramId: string): Promise<boolean> {
    const result = await this.channelRepository.delete({ telegramId });
    const removed = (result.affected ?? 0) > 0;
    
    if (removed) {
      // Invalidate cache when channels change
      await this.redisService.invalidateMandatoryChannels();
    }
    
    return removed;
  }

  /**
   * Deactivate a channel (soft delete)
   */
  async deactivateChannel(telegramId: string): Promise<boolean> {
    const channel = await this.channelRepository.findOne({
      where: { telegramId },
    });

    if (!channel) return false;

    channel.isActive = false;
    await this.channelRepository.save(channel);
    
    // Invalidate cache when channels change
    await this.redisService.invalidateMandatoryChannels();
    
    return true;
  }

  /**
   * Get all active mandatory channels (with Redis cache)
   */
  async getActiveChannels(): Promise<MandatoryChannel[]> {
    // Try cache first
    const cached = await this.redisService.getCachedMandatoryChannels();
    if (cached) {
      this.logger.debug('Mandatory channels loaded from cache');
      return cached as MandatoryChannel[];
    }

    const channels = await this.channelRepository.find({
      where: { isActive: true },
      order: { createdAt: 'ASC' },
    });

    // Cache the result
    await this.redisService.cacheMandatoryChannels(
      channels.map(ch => ({
        telegramId: ch.telegramId,
        link: ch.link,
        title: ch.title,
        type: ch.type,
      }))
    );
    this.logger.debug('Mandatory channels cached');

    return channels;
  }

  /**
   * Get all channels (including inactive)
   */
  async getAllChannels(): Promise<MandatoryChannel[]> {
    return this.channelRepository.find({
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Find channel by Telegram ID
   */
  async findByTelegramId(telegramId: string): Promise<MandatoryChannel | null> {
    return this.channelRepository.findOne({
      where: { telegramId },
    });
  }

  /**
   * Get channel count
   */
  async getActiveCount(): Promise<number> {
    return this.channelRepository.count({
      where: { isActive: true },
    });
  }
}
