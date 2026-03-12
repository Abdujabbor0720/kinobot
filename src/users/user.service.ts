import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * Create or update user from Telegram context
   */
  async upsertUser(
    telegramId: string,
    username?: string | null,
    firstName?: string | null,
    lastName?: string | null,
  ): Promise<User> {
    const existingUser = await this.userRepository.findOne({
      where: { telegramId },
    });

    if (existingUser) {
      // Update user info if changed
      let needsUpdate = false;
      
      if (username !== undefined && existingUser.username !== username) {
        existingUser.username = username;
        needsUpdate = true;
      }
      if (firstName !== undefined && existingUser.firstName !== firstName) {
        existingUser.firstName = firstName;
        needsUpdate = true;
      }
      if (lastName !== undefined && existingUser.lastName !== lastName) {
        existingUser.lastName = lastName;
        needsUpdate = true;
      }

      if (needsUpdate) {
        return this.userRepository.save(existingUser);
      }
      return existingUser;
    }

    // Create new user
    const user = this.userRepository.create({
      telegramId,
      username: username || null,
      firstName: firstName || null,
      lastName: lastName || null,
    });

    return this.userRepository.save(user);
  }

  /**
   * Find user by Telegram ID
   */
  async findByTelegramId(telegramId: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { telegramId },
    });
  }

  /**
   * Get total user count
   */
  async getTotalCount(): Promise<number> {
    return this.userRepository.count();
  }

  /**
   * Get users joined in the last N days
   */
  async getRecentUsers(days: number = 30): Promise<User[]> {
    const date = new Date();
    date.setDate(date.getDate() - days);

    return this.userRepository
      .createQueryBuilder('user')
      .where('user.joinedAt >= :date', { date })
      .orderBy('user.joinedAt', 'DESC')
      .getMany();
  }
}
