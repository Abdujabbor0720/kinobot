import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  // Cache TTL in seconds
  private readonly DEFAULT_TTL = 3600; // 1 hour
  private readonly MOVIE_TTL = 86400; // 24 hours
  private readonly USER_TTL = 1800; // 30 minutes
  private readonly CHANNEL_TTL = 300; // 5 minutes

  constructor(private readonly configService: ConfigService) {
    this.client = new Redis({
      host: this.configService.get<string>('redis.host'),
      port: this.configService.get<number>('redis.port'),
      password: this.configService.get<string>('redis.password'),
      db: this.configService.get<number>('redis.db'),
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      maxRetriesPerRequest: 3,
    });

    this.client.on('connect', () => {
      this.logger.log('✅ Redis connected successfully');
    });

    this.client.on('error', (err) => {
      this.logger.error('Redis connection error:', err);
    });
  }

  async onModuleDestroy() {
    await this.client.quit();
    this.logger.log('Redis connection closed');
  }

  /**
   * Get Redis client for direct operations
   */
  getClient(): Redis {
    return this.client;
  }

  // ==================== MOVIE CACHE ====================

  /**
   * Cache movie by code
   */
  async cacheMovie(code: string, movie: { messageId: string; sourceChannelId: string; title?: string }): Promise<void> {
    const key = `movie:${code}`;
    await this.client.setex(key, this.MOVIE_TTL, JSON.stringify(movie));
  }

  /**
   * Get cached movie by code
   */
  async getCachedMovie(code: string): Promise<{ messageId: string; sourceChannelId: string; title?: string } | null> {
    const key = `movie:${code}`;
    const data = await this.client.get(key);
    return data ? JSON.parse(data) : null;
  }

  /**
   * Delete movie from cache
   */
  async deleteCachedMovie(code: string): Promise<void> {
    const key = `movie:${code}`;
    await this.client.del(key);
  }

  // ==================== USER SUBSCRIPTION CACHE ====================

  /**
   * Cache user subscription status
   */
  async cacheUserSubscription(userId: number, isSubscribed: boolean): Promise<void> {
    const key = `user:sub:${userId}`;
    await this.client.setex(key, this.USER_TTL, isSubscribed ? '1' : '0');
  }

  /**
   * Get cached user subscription status
   */
  async getCachedUserSubscription(userId: number): Promise<boolean | null> {
    const key = `user:sub:${userId}`;
    const data = await this.client.get(key);
    if (data === null) return null;
    return data === '1';
  }

  /**
   * Invalidate user subscription cache
   */
  async invalidateUserSubscription(userId: number): Promise<void> {
    const key = `user:sub:${userId}`;
    await this.client.del(key);
  }

  /**
   * Invalidate all user subscription caches
   */
  async invalidateAllUserSubscriptions(): Promise<void> {
    const keys = await this.client.keys('user:sub:*');
    if (keys.length > 0) {
      await this.client.del(...keys);
    }
  }

  // ==================== MANDATORY CHANNELS CACHE ====================

  /**
   * Cache mandatory channels list
   */
  async cacheMandatoryChannels(channels: Array<{ telegramId: string; link: string; title: string; type: string }>): Promise<void> {
    const key = 'mandatory:channels';
    await this.client.setex(key, this.CHANNEL_TTL, JSON.stringify(channels));
  }

  /**
   * Get cached mandatory channels
   */
  async getCachedMandatoryChannels(): Promise<Array<{ telegramId: string; link: string; title: string; type: string }> | null> {
    const key = 'mandatory:channels';
    const data = await this.client.get(key);
    return data ? JSON.parse(data) : null;
  }

  /**
   * Invalidate mandatory channels cache
   */
  async invalidateMandatoryChannels(): Promise<void> {
    const key = 'mandatory:channels';
    await this.client.del(key);
    // Also invalidate all user subscriptions since channels changed
    await this.invalidateAllUserSubscriptions();
  }

  // ==================== RATE LIMITING ====================

  /**
   * Check and increment rate limit for a user
   * Returns true if within limit, false if exceeded
   */
  async checkRateLimit(userId: number, maxRequests: number = 30, windowSeconds: number = 60): Promise<boolean> {
    const key = `ratelimit:${userId}`;
    const current = await this.client.incr(key);
    
    if (current === 1) {
      await this.client.expire(key, windowSeconds);
    }
    
    return current <= maxRequests;
  }

  /**
   * Get remaining rate limit for user
   */
  async getRateLimitRemaining(userId: number, maxRequests: number = 30): Promise<number> {
    const key = `ratelimit:${userId}`;
    const current = await this.client.get(key);
    const used = current ? parseInt(current, 10) : 0;
    return Math.max(0, maxRequests - used);
  }

  // ==================== STATISTICS ====================

  /**
   * Increment daily movie request counter
   */
  async incrementDailyRequests(): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const key = `stats:requests:${today}`;
    await this.client.incr(key);
    await this.client.expire(key, 86400 * 7); // Keep for 7 days
  }

  /**
   * Get daily requests count
   */
  async getDailyRequests(date?: string): Promise<number> {
    const targetDate = date || new Date().toISOString().split('T')[0];
    const key = `stats:requests:${targetDate}`;
    const count = await this.client.get(key);
    return count ? parseInt(count, 10) : 0;
  }

  /**
   * Increment unique users counter
   */
  async trackUniqueUser(userId: number): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const key = `stats:users:${today}`;
    await this.client.sadd(key, userId.toString());
    await this.client.expire(key, 86400 * 7);
  }

  /**
   * Get unique users count for today
   */
  async getUniqueUsersCount(date?: string): Promise<number> {
    const targetDate = date || new Date().toISOString().split('T')[0];
    const key = `stats:users:${targetDate}`;
    return this.client.scard(key);
  }

  // ==================== GENERIC CACHE OPERATIONS ====================

  /**
   * Set value with TTL
   */
  async set(key: string, value: string, ttl: number = this.DEFAULT_TTL): Promise<void> {
    await this.client.setex(key, ttl, value);
  }

  /**
   * Get value
   */
  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  /**
   * Delete key
   */
  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  /**
   * Check if key exists
   */
  async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(key);
    return result === 1;
  }

  /**
   * Flush all cache (use with caution!)
   */
  async flushAll(): Promise<void> {
    await this.client.flushdb();
    this.logger.warn('Redis cache flushed');
  }
}
