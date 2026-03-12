import { registerAs } from '@nestjs/config';

export const databaseConfig = registerAs('database', () => {
  if (!process.env.DB_HOST) throw new Error('DB_HOST is not defined in .env');
  if (!process.env.DB_USERNAME) throw new Error('DB_USERNAME is not defined in .env');
  if (!process.env.DB_PASSWORD) throw new Error('DB_PASSWORD is not defined in .env');
  if (!process.env.DB_DATABASE) throw new Error('DB_DATABASE is not defined in .env');

  return {
    type: 'postgres' as const,
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    entities: [__dirname + '/../entities/*.entity{.ts,.js}'],
    synchronize: process.env.NODE_ENV !== 'production',
    logging: process.env.NODE_ENV !== 'production',
  };
});

export const botConfig = registerAs('bot', () => {
  if (!process.env.BOT_TOKEN) throw new Error('BOT_TOKEN is not defined in .env');
  if (!process.env.ADMIN_TELEGRAM_ID) throw new Error('ADMIN_TELEGRAM_ID is not defined in .env');
  if (!process.env.SOURCE_CHANNEL_ID) throw new Error('SOURCE_CHANNEL_ID is not defined in .env');

  return {
    token: process.env.BOT_TOKEN,
    adminTelegramId: process.env.ADMIN_TELEGRAM_ID,
    sourceChannelId: process.env.SOURCE_CHANNEL_ID,
  };
});

export const redisConfig = registerAs('redis', () => {
  if (!process.env.REDIS_HOST) throw new Error('REDIS_HOST is not defined in .env');

  return {
    host: process.env.REDIS_HOST,
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
    db: parseInt(process.env.REDIS_DB || '0', 10),
  };
});
