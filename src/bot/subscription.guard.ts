import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Context, Telegraf } from 'telegraf';
import { ChannelService, JoinRequestService } from '../admin';
import { RedisService } from '../redis';
import { MandatoryChannel, ChannelType } from '../entities';

export interface SubscriptionCheckResult {
  isSubscribed: boolean;
  missingChannels: MandatoryChannel[];
}

@Injectable()
export class SubscriptionGuard {
  private readonly logger = new Logger(SubscriptionGuard.name);

  constructor(
    private readonly channelService: ChannelService,
    private readonly joinRequestService: JoinRequestService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Check if user is subscribed to all mandatory channels
   * Uses Redis cache to avoid repeated Telegram API calls
   */
  async checkSubscription(
    bot: Telegraf<Context>,
    userId: number,
    forceCheck: boolean = false,
  ): Promise<SubscriptionCheckResult> {
    const channels = await this.channelService.getActiveChannels();
    
    this.logger.debug(`Active channels count: ${channels.length}`);
    
    // If no mandatory channels, allow access
    if (channels.length === 0) {
      this.logger.debug('No mandatory channels, allowing access');
      return { isSubscribed: true, missingChannels: [] };
    }

    // Check Redis cache first (unless force check)
    if (!forceCheck) {
      const cachedResult = await this.redisService.getCachedUserSubscription(userId);
      if (cachedResult === true) {
        this.logger.debug(`User ${userId} subscription found in cache: subscribed`);
        return { isSubscribed: true, missingChannels: [] };
      }
    }

    const missingChannels: MandatoryChannel[] = [];

    for (const channel of channels) {
      this.logger.debug(`Checking membership for channel: ${channel.title} (${channel.telegramId}), type: ${channel.type}`);
      const isMember = await this.isUserMember(bot, userId, channel);
      this.logger.debug(`User ${userId} is member of ${channel.title}: ${isMember}`);
      if (!isMember) {
        missingChannels.push(channel);
      }
    }

    const isSubscribed = missingChannels.length === 0;
    this.logger.debug(`User ${userId} subscription result: isSubscribed=${isSubscribed}, missing=${missingChannels.length}`);

    // Cache the result (only if subscribed, so unsubscribed users check again)
    if (isSubscribed) {
      await this.redisService.cacheUserSubscription(userId, true);
      this.logger.debug(`User ${userId} subscription cached: subscribed`);
    }

    return {
      isSubscribed,
      missingChannels,
    };
  }

  /**
   * Check if user is a member of a specific channel/group
   * For REQUEST type channels, we check if user has sent a join request
   */
  private async isUserMember(
    bot: Telegraf<Context>,
    userId: number,
    channel: MandatoryChannel,
  ): Promise<boolean> {
    try {
      this.logger.debug(
        `Checking membership for channel: ${channel.title} (${channel.telegramId}), type: ${channel.type}`
      );

      // FIRST: Check if user has sent a join request (works for ALL channel types)
      // This handles zayafka channels even if they were saved as 'private' type
      const hasRequested = await this.joinRequestService.hasUserRequested(
        userId.toString(),
        channel.telegramId,
      );
      
      if (hasRequested) {
        this.logger.debug(
          `User ${userId} has sent join request to ${channel.title} - PASS`
        );
        return true;
      }

      // SECOND: Check actual membership via Telegram API
      try {
        const chatMember = await bot.telegram.getChatMember(
          channel.telegramId,
          userId,
        );
        
        const validStatuses = ['creator', 'administrator', 'member'];
        if (validStatuses.includes(chatMember.status)) {
          this.logger.debug(
            `User ${userId} is ${chatMember.status} of ${channel.title} - PASS`
          );
          return true;
        }
        
        // Check restricted status with is_member
        if (
          chatMember.status === 'restricted' &&
          'is_member' in chatMember &&
          chatMember.is_member
        ) {
          this.logger.debug(
            `User ${userId} is restricted but member of ${channel.title} - PASS`
          );
          return true;
        }
        
        this.logger.debug(
          `User ${userId} status in ${channel.title}: ${chatMember.status} - FAIL`
        );
      } catch (error: any) {
        // Bot might not have access to check membership
        this.logger.debug(
          `Cannot check membership for ${channel.title}: ${error.message}`
        );
      }

      return false;
    } catch (error: any) {
      // If bot can't access the chat, log and assume not subscribed
      this.logger.warn(
        `Failed to check membership for channel ${channel.telegramId}: ${error.message}`,
      );
      return false;
    }
  }

  /**
   * Generate inline keyboard buttons for missing channels
   */
  generateSubscriptionKeyboard(missingChannels: MandatoryChannel[]) {
    const channelButtons = missingChannels.map((channel) => [
      {
        text: `📢 ${channel.title} ga qoshiling`,
        url: channel.link,
      },
    ]);

    // Add check button as a separate row
    const checkButton = [
      {
        text: '✅ Tekshirish',
        callback_data: 'check_subscription',
      },
    ];

    return {
      inline_keyboard: [...channelButtons, checkButton],
    };
  }

  /**
   * Get subscription message
   */
  getSubscriptionMessage(missingCount: number): string {
    if (missingCount === 1) {
      return `⚠️ Botdan foydalanish uchun quyidagi kanal(guruh)ga azo boling va "Tekshirish" tugmasini bosing:`;
    }
    return `⚠️ Botdan foydalanish uchun quyidagi ${missingCount} ta kanal(guruh)ga azo bo'ling va "Tekshirish" tugmasini bosing:`;
  }
}
 