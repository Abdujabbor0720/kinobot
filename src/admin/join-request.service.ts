import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JoinRequest } from '../entities';
import { RedisService } from '../redis';

@Injectable()
export class JoinRequestService {
  private readonly logger = new Logger(JoinRequestService.name);

  constructor(
    @InjectRepository(JoinRequest)
    private readonly joinRequestRepository: Repository<JoinRequest>,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Save a join request when user requests to join a channel/group
   */
  async saveJoinRequest(
    userId: string,
    channelId: string,
    username?: string,
    firstName?: string,
  ): Promise<JoinRequest> {
    // Check if request already exists
    const existing = await this.joinRequestRepository.findOne({
      where: { userId, channelId },
    });

    if (existing) {
      this.logger.debug(`Join request already exists: user ${userId} -> channel ${channelId}`);
      return existing;
    }

    const request = this.joinRequestRepository.create({
      userId,
      channelId,
      username: username || null,
      firstName: firstName || null,
      isApproved: false,
    });

    const saved = await this.joinRequestRepository.save(request);
    this.logger.log(`Saved join request: user ${userId} -> channel ${channelId}`);

    // Invalidate user subscription cache
    await this.redisService.invalidateUserSubscription(parseInt(userId));

    return saved;
  }

  /**
   * Mark a join request as approved
   */
  async approveRequest(userId: string, channelId: string): Promise<boolean> {
    const request = await this.joinRequestRepository.findOne({
      where: { userId, channelId },
    });

    if (!request) {
      return false;
    }

    request.isApproved = true;
    request.approvedAt = new Date();
    await this.joinRequestRepository.save(request);

    // Invalidate user subscription cache
    await this.redisService.invalidateUserSubscription(parseInt(userId));

    this.logger.log(`Approved join request: user ${userId} -> channel ${channelId}`);
    return true;
  }

  /**
   * Check if user has sent a join request to a channel
   */
  async hasUserRequested(userId: string, channelId: string): Promise<boolean> {
    const count = await this.joinRequestRepository.count({
      where: { userId, channelId },
    });
    return count > 0;
  }

  /**
   * Check if user's request was approved
   */
  async isUserApproved(userId: string, channelId: string): Promise<boolean> {
    const request = await this.joinRequestRepository.findOne({
      where: { userId, channelId, isApproved: true },
    });
    return !!request;
  }

  /**
   * Get all pending requests for a channel
   */
  async getPendingRequests(channelId: string): Promise<JoinRequest[]> {
    return this.joinRequestRepository.find({
      where: { channelId, isApproved: false },
      order: { requestedAt: 'DESC' },
    });
  }

  /**
   * Delete a join request (when user leaves or is declined)
   */
  async deleteRequest(userId: string, channelId: string): Promise<boolean> {
    const result = await this.joinRequestRepository.delete({ userId, channelId });
    return (result.affected ?? 0) > 0;
  }
}
