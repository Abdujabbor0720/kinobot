import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseConfig, botConfig, redisConfig } from './config';
import { BotModule } from './bot';
import { MovieModule } from './movies';
import { UserModule } from './users';
import { AdminModule } from './admin';
import { RedisModule } from './redis';
import { User, Movie, MandatoryChannel, JoinRequest } from './entities';

@Module({
  imports: [
    // Load environment variables
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, botConfig, redisConfig],
      envFilePath: '.env',
    }),
    
    // Redis module (Global)
    RedisModule,
    
    // TypeORM configuration
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('database.host'),
        port: configService.get<number>('database.port'),
        username: configService.get<string>('database.username'),
        password: configService.get<string>('database.password'),
        database: configService.get<string>('database.database'),
        entities: [User, Movie, MandatoryChannel, JoinRequest],
        synchronize: process.env.NODE_ENV !== 'production',
        logging: process.env.NODE_ENV !== 'production',
        // Connection pool settings for high performance
        extra: {
          max: 20, // Maximum number of connections
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 2000,
        },
      }),
      inject: [ConfigService],
    }),
    
    // Feature modules
    BotModule,
    MovieModule,
    UserModule,
    AdminModule,
  ],
})
export class AppModule {}
