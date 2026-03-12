import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Movie } from '../entities';
import { RedisService } from '../redis';

@Injectable()
export class MovieService {
  private readonly logger = new Logger(MovieService.name);

  constructor(
    @InjectRepository(Movie)
    private readonly movieRepository: Repository<Movie>,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Save a new movie to the database
   * Uses upsert to handle duplicate codes gracefully
   */
  async saveMovie(
    code: string,
    messageId: string,
    sourceChannelId: string,
    title?: string,
  ): Promise<Movie> {
    // Check if movie with this code already exists
    const existingMovie = await this.movieRepository.findOne({
      where: { code },
    });

    let movie: Movie;

    if (existingMovie) {
      // Update existing movie
      existingMovie.messageId = messageId;
      existingMovie.sourceChannelId = sourceChannelId;
      if (title) existingMovie.title = title;
      movie = await this.movieRepository.save(existingMovie);
    } else {
      // Create new movie
      movie = this.movieRepository.create({
        code,
        messageId,
        sourceChannelId,
        title: title || null,
      });
      movie = await this.movieRepository.save(movie);
    }

    // Update Redis cache
    await this.redisService.cacheMovie(code, {
      messageId: movie.messageId,
      sourceChannelId: movie.sourceChannelId,
      title: movie.title || undefined,
    });

    this.logger.debug(`Movie cached: ${code}`);
    return movie;
  }

  /**
   * Find movie by code - uses Redis cache first, then B-tree index for O(log n) lookup
   */
  async findByCode(code: string): Promise<Movie | null> {
    // Try Redis cache first
    const cached = await this.redisService.getCachedMovie(code);
    if (cached) {
      this.logger.debug(`Movie found in cache: ${code}`);
      // Return as Movie-like object
      return {
        id: 0,
        code,
        messageId: cached.messageId,
        sourceChannelId: cached.sourceChannelId,
        title: cached.title || null,
        createdAt: new Date(),
      } as Movie;
    }

    // Fallback to database
    const movie = await this.movieRepository.findOne({
      where: { code },
    });

    if (movie) {
      // Cache for next time
      await this.redisService.cacheMovie(code, {
        messageId: movie.messageId,
        sourceChannelId: movie.sourceChannelId,
        title: movie.title || undefined,
      });
      this.logger.debug(`Movie loaded from DB and cached: ${code}`);
    }

    return movie;
  }

  /**
   * Get total movie count
   */
  async getTotalCount(): Promise<number> {
    return this.movieRepository.count();
  }

  /**
   * Get recent movies
   */
  async getRecentMovies(limit: number = 10): Promise<Movie[]> {
    return this.movieRepository.find({
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
